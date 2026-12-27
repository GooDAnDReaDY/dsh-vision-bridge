import { createHash } from 'node:crypto'
import { bestEffort, deriveKeyLabel, VISION_PASS, collectText } from './vision-core.js'
export { deriveKeyLabel } from './vision-core.js'
// dsh-vision-bridge — channels driver.
//
// Resolves a description for one image by walking a list of channels. Each
// channel knows how to push bytes+prompt to a vision model and read the answer.
//
// Channel shapes (config.channels[]):
//   {type:'dsh-catalog', provider, model}
//   {type:'openai-compatible', baseURL, apiKey?, model, protocol?: 'openai-chat'|'openai-responses'}
//   {type:'ollama', baseURL?, model}
//   {type:'custom', baseURL, apiKey?, requestTemplate, responsePath}
//
// Keys are resolved in this order per channel:
//   1. apiKey from the channel entry (if non-empty string)
//   2. process.env[KEY_NAME] where KEY_NAME is each name in config.keysFromEnv
//      (case-sensitive; <PROVIDER>_API_KEY placeholders must be set by the user)
// If both are empty, the channel is treated as anonymous / local.
//
// All network errors are non-fatal: the next channel is tried. When all channels
// fail, the driver returns {ok:false, reason} for the host to decide between
// placeholder text (failureMode='placeholder') and an exception
// (failureMode='error').
//
// ponytail: pure stdlib (fetch + AbortController); no SDK per provider. If we
// ever need streaming of intermediate tokens, that is a bigger rewrite — for
// now, one request, one final string, and the host collects it.

const DEFAULT_KEYS_FROM_ENV = ['VISION_API_KEY', 'DASHSCOPE_API_KEY', 'OPENAI_API_KEY', 'ZHIPUAI_API_KEY']

/** Split a possibly comma-separated key string into a clean list. */
function splitKeys(value) {
  return String(value || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
}

/** All keys for a channel, in priority order: entry apiKey first, then each env var (comma-split). */
export function resolveApiKeys(channelEntry, keysFromEnv = DEFAULT_KEYS_FROM_ENV) {
  const out = []
  if (channelEntry && typeof channelEntry.apiKey === 'string' && channelEntry.apiKey.trim()) {
    out.push(...splitKeys(channelEntry.apiKey))
  }
  for (const name of keysFromEnv) {
    const v = process.env[name]
    if (typeof v === 'string' && v.trim()) out.push(...splitKeys(v))
  }
  return [...new Set(out)] // dedupe, keep order
}

/** Legacy single-key resolver, kept for API compat. */
export function resolveApiKey(channelEntry, keysFromEnv = DEFAULT_KEYS_FROM_ENV) {
  return resolveApiKeys(channelEntry, keysFromEnv)[0] || ''
}

const OLLAMA_VISION_KEYWORDS = ['llava', 'vision', 'minicpm', 'bakllava', 'moondream', 'internvl', 'cogvlm', 'yi-vision', 'phi3-vision']

export async function discoverOllamaVisionModels(baseURL = 'http://localhost:11434/v1') {
  try {
    const res = await fetch(baseURL.replace(/\/v1\/?$/, '') + '/api/tags', {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) return []
    const data = await res.json()
    const models = Array.isArray(data && data.models) ? data.models : []
    return models.filter((m) => {
      if (!m || !m.name) return false
      const nameMatch = OLLAMA_VISION_KEYWORDS.some((kw) => m.name.toLowerCase().includes(kw))
      const capMatch = Array.isArray(m.details?.capabilities) && m.details.capabilities.includes('vision')
      return nameMatch || capMatch
    }).map((m) => ({
      name: m.name,
      size: m.size || 0,
      capabilities: m.details?.capabilities || [],
    }))
  } catch {
    return []
  }
}

/** Single attempt: send bytes+prompt to one channel, return {ok, description} or {ok:false, reason, status}. */
export async function runChannel(channel, {bytes, contentType, prompt, model, timeoutMs, signal, detail, stream, keysFromEnv, llm, attachments, visionSelection, collectText: customCollectText} = {}) {
  const t = channel && channel.type
  try {
    if (t === 'dsh-catalog') return await runDshCatalog({channel, bytes, contentType, prompt, model, timeoutMs, signal, keysFromEnv, llm, attachments, visionSelection, collectText: customCollectText})
    if (t === 'openai-compatible' || t === 'ollama') return await runOpenAIChat({channel, bytes, contentType, prompt, model, timeoutMs, signal, detail, stream, keysFromEnv})
    if (t === 'custom') return await runCustom({channel, bytes, contentType, prompt, model, timeoutMs, signal, keysFromEnv})
    if (t === 'webhook') return await runWebhook({channel, bytes, contentType, prompt, model, timeoutMs, signal, keysFromEnv})
    if (t === 'vllm' || t === 'sglang') return await runVLLM({channel, bytes, contentType, prompt, model, timeoutMs, signal, stream, keysFromEnv})
    return {ok: false, reason: 'unknown channel type: ' + String(t)}
  } catch (error) {
    return {ok: false, reason: error && error.message ? error.message : String(error)}
  }
}

// Block 5 (#386): dsh-catalog channel — dispatch image & prompt to host llm.stream
async function runDshCatalog({channel, bytes, contentType, prompt, model, timeoutMs, signal, llm, attachments, visionSelection, collectText: customCollectText}) {
  const hostLlm = llm || channel?.llm
  if (!hostLlm || typeof hostLlm.stream !== 'function') {
    return { ok: false, reason: 'dsh-catalog runs through ctx.llm, host llm service is unavailable' }
  }
  let provider = channel.provider
  let useModel = model || channel.model
  if ((!provider || !useModel) && typeof visionSelection === 'function') {
    try {
      const selected = await visionSelection()
      if (selected) {
        provider = provider || selected.provider
        useModel = useModel || selected.model
      }
    } catch (err) {
      return { ok: false, reason: 'dsh-catalog model resolution failed: ' + (err?.message || String(err)) }
    }
  }
  if (!provider || !useModel) {
    return { ok: false, reason: 'dsh-catalog: provider and model are required' }
  }

  let savedRef = null
  const hostAttachments = attachments || channel?.attachments
  if (hostAttachments && typeof hostAttachments.saveImage === 'function') {
    try {
      savedRef = await hostAttachments.saveImage({
        data: bytes,
        mediaType: contentType || 'image/png',
        name: 'vision-input',
      })
    } catch (err) { if (err) { /* best-effort */ }
      // Best-effort attachment persistence; fallback to inline data url
    }
  }

  const content = []
  if (savedRef) {
    content.push({ type: 'image', attachment: savedRef })
  } else {
    const dataUrl = buildDataUrl(bytes, contentType)
    content.push({ type: 'image', url: dataUrl, image: dataUrl })
  }
  if (prompt) {
    content.push({ type: 'text', text: prompt })
  }

  try {
    const chunks = hostLlm.stream({
      ...(signal ? { signal } : {}),
      provider,
      model: useModel,
      messages: [{ role: 'user', content }],
      ...(timeoutMs > 0 ? { maxTokens: 1024 } : {}),
      [VISION_PASS]: true,
    })

    const textFn = customCollectText || collectText
    const desc = (await textFn(chunks)).trim()
    if (!desc) {
      return { ok: false, reason: 'dsh-catalog returned empty response', provider, model: useModel }
    }
    return { ok: true, description: desc, provider, model: useModel }
  } catch (err) {
    return { ok: false, reason: err?.message || String(err), provider, model: useModel }
  }
}

// Block 0.4.0 (#84): webhook channel — POST image to user-provided URL, expect {description} JSON.
async function runWebhook({channel, bytes, contentType, prompt, model, timeoutMs, signal, keysFromEnv}) {
  const url = channel.baseURL || channel.url
  if (!url) return {ok: false, reason: 'webhook: baseURL (or url) is required'}
  const apiKey = resolveApiKey(channel, keysFromEnv)
  const headers = {'Content-Type': 'application/json'}
  if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey
  let body
  if (channel.protocol === 'jsonrpc') {
    body = JSON.stringify({
      jsonrpc: '2.0',
      method: channel.method || 'describe',
      params: {
        image: buildDataUrl(bytes, contentType),
        mime: contentType || 'image/png',
        prompt: prompt || '',
        ...(model ? {model} : {}),
      },
      id: 1,
    })
  } else {
    body = JSON.stringify({
      image: buildDataUrl(bytes, contentType),
      mime: contentType || 'image/png',
      prompt: prompt || '',
      ...(model ? {model} : {}),
    })
  }
  const res = await fetch(url, { method: 'POST', headers, body, signal: mergeSignal(timeoutMs, signal) })
  if (res.status === 429 || res.status === 401 || res.status === 402 || res.status === 403) {
    return {ok: false, reason: 'http ' + res.status, status: res.status}
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    return {ok: false, reason: 'http ' + res.status + ': ' + text.slice(0, 200)}
  }
  const data = await res.json().catch(() => null)
  if (channel.protocol === 'jsonrpc') {
    if (data && data.error) {
      return {ok: false, reason: 'jsonrpc error: ' + (data.error.message || JSON.stringify(data.error))}
    }
    const result = data?.result
    const description = result?.description ?? result?.text ?? result?.result
    if (typeof description !== 'string' || !description.trim()) {
      return {ok: false, reason: 'jsonrpc: no description in result'}
    }
    return {ok: true, description: description.trim()}
  }
  // Accept {description}, {text}, or {result} as response shapes.
  const description = data?.description ?? data?.text ?? data?.result
  if (typeof description !== 'string' || !description.trim()) {
    return {ok: false, reason: 'webhook returned no description'}
  }
  return {ok: true, description: description.trim()}
}

async function runVLLM({channel, bytes, contentType, prompt, model, timeoutMs, signal, stream, keysFromEnv}) {
  const baseURL = (channel.baseURL || '').replace(/\/+$/, '')
  if (!baseURL) return {ok: false, reason: 'vllm: baseURL is required'}
  const apiKey = resolveApiKey(channel, keysFromEnv)
  const useModel = model || channel.model
  if (!useModel) return {ok: false, reason: 'vllm: model is required'}
  const dataUrl = buildDataUrl(bytes, contentType)
  const headers = {'Content-Type': 'application/json'}
  if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey
  const params = channel.params || {}
  const body = {
    model: useModel,
    messages: [{role: 'user', content: [
      {type: 'text', text: prompt},
      {type: 'image_url', image_url: {url: dataUrl}},
    ]}],
    max_tokens: params.max_tokens || 1024,
    ...(params.top_p != null ? {top_p: params.top_p} : {}),
    ...(params.repetition_penalty != null ? {repetition_penalty: params.repetition_penalty} : {}),
    ...(params.min_p != null ? {min_p: params.min_p} : {}),
    ...(params.top_k != null ? {top_k: params.top_k} : {}),
    ...(params.temperature != null ? {temperature: params.temperature} : {}),
    ...(stream ? {stream: true} : {}),
  }
  const res = await fetch(baseURL + '/chat/completions', {
    method: 'POST', headers, body: JSON.stringify(body),
    signal: mergeSignal(timeoutMs, signal),
  })
  if (res.status === 429 || res.status === 401 || res.status === 402 || res.status === 403) {
    return {ok: false, reason: 'http ' + res.status, status: res.status}
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    return {ok: false, reason: 'http ' + res.status + ': ' + text.slice(0, 200)}
  }
  if (stream) {
    const {content, usage} = await collectStreamDeltas(res)
    if (content === null) return {ok: false, reason: 'empty completion'}
    return {ok: true, description: content, usage}
  }
  const data = await res.json().catch(() => null)
  const content = data?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim()) return {ok: false, reason: 'empty completion'}
  return {ok: true, description: content.trim(), usage: data?.usage}
}

function mergeSignal(timeoutMs, callSignal) {
  const ms = Math.max(1, timeoutMs || 30000);
  if (typeof AbortSignal.any === 'function') {
    return callSignal
      ? AbortSignal.any([AbortSignal.timeout(ms), callSignal])
      : AbortSignal.timeout(ms);
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => { bestEffort('channel.timeoutAbort', () => ctrl.abort(new Error('timeout'))) }, ms);
  if (callSignal) {
    if (callSignal.aborted) {
      clearTimeout(t);
      ctrl.abort(callSignal.reason);
    } else {
      callSignal.addEventListener('abort', () => {
        clearTimeout(t);
        bestEffort('channel.signalAbort', () => ctrl.abort(callSignal.reason))
      }, { once: true });
    }
  }
  ctrl.signal.addEventListener('abort', () => clearTimeout(t), { once: true });
  return ctrl.signal;
}

function buildDataUrl(bytes, contentType) {
  const mime = contentType || 'image/png'
  return 'data:' + mime + ';base64,' + Buffer.from(bytes).toString('base64')
}

// #93: map endpoint content-safety rejections to VISION_CONTENT_FILTERED instead
// of a generic backend error. Matched on common markers in the response body.
const CONTENT_FILTERED_RE = /content_?filter|safety|inappropriate|violat(?:e|ion)|refus|blocked by our/i



async function runOpenAIChat({channel, bytes, contentType, prompt, model, timeoutMs, signal, detail, stream, keysFromEnv}) {
  const baseURL = (channel.baseURL || (channel.type === 'ollama' ? 'http://localhost:11434/v1' : '')).replace(/\/+$/, '')
  if (!baseURL) return {ok: false, reason: 'openai-compatible: baseURL is required'}
  const keys = resolveApiKeys(channel, keysFromEnv)
  const useModel = model || channel.model
  if (!useModel) return {ok: false, reason: 'openai-compatible: model is required'}
  const dataUrl = buildDataUrl(bytes, contentType)
  const body = {
    model: useModel,
    messages: [{role: 'user', content: [
      {type: 'text', text: prompt},
      {type: 'image_url', image_url: {url: dataUrl, ...(detail ? {detail} : {})}},
    ]}],
    max_tokens: 1024,
    // #106: streaming — faster first token, better UX. Non-stream fallback kept.
    ...(stream ? {stream: true} : {}),
  }
  // #86/#89/#92: rotate keys on auth/rate-limit/quota; Retry-After-aware backoff.
  const keysToTry = keys.length ? keys : ['']
  let lastStatus = 0, lastRetry = 0
  for (let i = 0; i < keysToTry.length; i++) {
    const apiKey = keysToTry[i]
    const headers = {'Content-Type': 'application/json'}
    if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey
    const res = await fetch(baseURL + '/chat/completions', {
      method: 'POST', headers, body: JSON.stringify(body),
      signal: mergeSignal(timeoutMs, signal),
    })
    if (res.status === 429 || res.status === 401 || res.status === 402 || res.status === 403) {
      lastStatus = res.status
      const ra = Number(res.headers?.get?.('retry-after'))
      if (Number.isFinite(ra) && ra > 0 && ra > lastRetry) lastRetry = ra
      if (i < keysToTry.length - 1) continue // try next key
      return {ok: false, reason: 'http ' + res.status + (lastRetry ? ' (retry-after ' + lastRetry + 's)' : ''), status: res.status, retryAfterSec: lastRetry || undefined}
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      if (CONTENT_FILTERED_RE.test(text)) {
        return {ok: false, reason: 'VISION_CONTENT_FILTERED', code: 'VISION_CONTENT_FILTERED', status: res.status}
      }
      return {ok: false, reason: 'http ' + res.status + ': ' + text.slice(0, 200)}
    }
    // #106: stream path — collect SSE deltas.
    if (stream) {
      const {content, usage} = await collectStreamDeltas(res)
      if (content === null) {
        return {ok: false, reason: 'empty completion'}
      }
      return {ok: true, description: content, keyUsed: deriveKeyLabel(apiKey, channel.apiKeyRef), usage}
    }
    const data = await res.json().catch(() => null)
    if (CONTENT_FILTERED_RE.test(JSON.stringify(data || {}))) {
      return {ok: false, reason: 'VISION_CONTENT_FILTERED', code: 'VISION_CONTENT_FILTERED', status: res.status}
    }
    const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content
    if (typeof content !== 'string' || !content.trim()) {
      return {ok: false, reason: 'empty completion'}
    }
    // #98: label which key this read consumed for quota attribution.
    // #107: real token usage from the provider response (accurate cost).
    const usage = data && data.usage
    return {ok: true, description: content.trim(), keyUsed: deriveKeyLabel(apiKey, channel.apiKeyRef), usage}
  }
  return {ok: false, reason: 'openai-compatible: no keys succeeded', status: lastStatus || undefined, retryAfterSec: lastRetry || undefined}
}

// #106: read an SSE stream of chat.completion.chunk events and concatenate the
// text deltas. Returns {content, usage} where content is null when no text was
// produced. Handles both `data:` lines and the final `[DONE]` sentinel;
// tolerates providers that omit it. Some providers include `usage` in the last
// chunk — captured when present (#107).
async function collectStreamDeltas(res) {
  if (!res || !res.body) return {content: null, usage: undefined}
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let out = ''
  let usage
  try {
    for (;;) {
      const {done, value} = await reader.read()
      if (done) break
      buffer += decoder.decode(value, {stream: true})
      let idx
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).trim()
        buffer = buffer.slice(idx + 1)
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (payload === '[DONE]') return {content: out.trim() || null, usage}
        let chunk
        try { chunk = JSON.parse(payload) } catch { continue }
        if (chunk && chunk.usage) usage = chunk.usage
        const delta = chunk && chunk.choices && chunk.choices[0] && chunk.choices[0].delta && chunk.choices[0].delta.content
        if (typeof delta === 'string') out += delta
      }
    }
  } finally {
    bestEffort('channel.readerRelease', () => reader.releaseLock())
  }
  return {content: out.trim() || null, usage}
}

async function runCustom({channel, bytes, contentType, prompt, model, timeoutMs, signal, keysFromEnv}) {
  if (!channel.baseURL) return {ok: false, reason: 'custom: baseURL is required'}
  if (!channel.requestTemplate) return {ok: false, reason: 'custom: requestTemplate is required'}
  if (!channel.responsePath) return {ok: false, reason: 'custom: responsePath is required'}
  const apiKey = resolveApiKey(channel, keysFromEnv)
  const useModel = model || channel.model || ''
  const dataUrl = buildDataUrl(bytes, contentType)
  const pureBase64 = Buffer.from(bytes).toString('base64')
  const mime = contentType || 'image/png'
  const rawTemplate = String(channel.requestTemplate)
  // Ponytail: very small placeholder substitution. JSON values must be written
  // unquoted in the template ({{model}}, {{prompt}}, {{image}}, {{dataUrl}},
  // {{mime}}). Quoting them in the template yields ""..."" — user's bug, not ours.
  const bodyStr = rawTemplate
    .replace(/\{\{model\}\}/g, () => JSON.stringify(useModel))
    .replace(/\{\{prompt\}\}/g, () => JSON.stringify(prompt))
    .replace(/\{\{dataUrl\}\}/g, () => JSON.stringify(dataUrl))
    .replace(/\{\{image\}\}/g, () => JSON.stringify(pureBase64))
    .replace(/\{\{mime\}\}/g, () => JSON.stringify(mime))
  const headers = {'Content-Type': 'application/json'}
  if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey
  const res = await fetch(channel.baseURL, {
    method: 'POST',
    headers,
    body: bodyStr,
    signal: mergeSignal(timeoutMs, signal),
  })
  if (res.status === 429 || res.status === 401 || res.status === 402 || res.status === 403) {
    return {ok: false, reason: 'http ' + res.status, status: res.status}
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    return {ok: false, reason: 'http ' + res.status + ': ' + text.slice(0, 200)}
  }
  const data = await res.json().catch(() => null)
  const value = pickByPath(data, channel.responsePath)
  if (typeof value !== 'string' || !value.trim()) return {ok: false, reason: 'responsePath did not yield a string'}
  return {ok: true, description: value.trim()}
}

function pickByPath(obj, path) {
  if (!obj || !path) return undefined
  const parts = String(path).split('.').filter(Boolean)
  let cur = obj
  for (const p of parts) {
    if (cur === null || cur === undefined) return undefined
    cur = /^\d+$/.test(p) ? cur[Number(p)] : cur[p]
  }
  return cur
}

/**
 * Walk a list of channels sequentially until one returns ok=true. Per-channel
 * cooldown: a channel that failed recently is skipped for cooldownMs.
 *
 * @param {Array<object>} channels  config.channels[]
  * @param {object} ctx  {bytes, contentType, prompt, timeoutMs, cooldownMs, signal, llm, attachments, fallback}
 * @returns {Promise<{ok:boolean, description?:string, provider?:string, model?:string, channel?:object, reason?:string, attempts?:Array}>}
 */
export async function runChannels(channels, ctx) {
  const cooldowns = ctx.cooldowns instanceof Map ? ctx.cooldowns : new Map()
  const circuitStates = ctx.circuitStates instanceof Map ? ctx.circuitStates : new Map()
  const latencies = ctx.latencies instanceof Map ? ctx.latencies : new Map()
  const mode = ctx.fallback || 'sequential'
  const attempts = []

  // #87: prioritized failover — stable sort by tier (higher = preferred), then keep declaration order.
  channels = channels.slice().sort((a, b) => (b.tier || 0) - (a.tier || 0))

  // Block 5 (0.2.10): parallel-race — all channels at once, first ok wins.
  if (mode === 'parallel-race') {
    const eligible = []
    for (const channel of channels) {
      const key = channelKey(channel)
      if (isCircuitOpen(circuitStates, key)) { attempts.push({channel: key, skipped: 'circuit-open'}); continue }
      const expiresAt = cooldowns.get(key) || 0
      if (Date.now() < expiresAt) { attempts.push({channel: key, skipped: 'cooldown'}); continue }
      eligible.push({channel, key})
    }
    if (eligible.length === 0) return {ok: false, reason: 'all channels failed', attempts}
    const controllers = new Map()
    const runners = eligible.map(({channel, key}) => {
      const ctrl = new AbortController()
      controllers.set(key, ctrl)
      if (ctx.signal) {
        if (ctx.signal.aborted) ctrl.abort(ctx.signal.reason)
        else ctx.signal.addEventListener('abort', () => ctrl.abort(ctx.signal.reason), { once: true })
      }
      const t0 = Date.now()
      return runChannel(channel, {
        bytes: ctx.bytes,
        contentType: ctx.contentType,
        prompt: ctx.prompt,
        model: ctx.model,
        timeoutMs: ctx.timeoutMs,
        signal: ctrl.signal,
        detail: ctx.detail,
        stream: ctx.stream,
        keysFromEnv: ctx.keysFromEnv,
        llm: ctx.llm,
        attachments: ctx.attachments,
        visionSelection: ctx.visionSelection,
        collectText: ctx.collectText,
      }).then((r) => {
        recordLatency(latencies, key, Date.now() - t0)
        const entry = { channel: key, ok: !!r.ok, reason: r.reason, status: r.status }
        if (r.ok && r.keyUsed) entry.key = r.keyUsed
        if (r.ok) entry.code = r.code
        attempts.push(entry)
        if (!r.ok) {
          circuitFailure(circuitStates, key)
          if (ctx.cooldownMs > 0) cooldowns.set(key, Date.now() + ctx.cooldownMs)
          throw Object.assign(new Error(r.reason || 'channel failed'), { channel, key, result: r })
        }
        return { ...r, channel, key }
      })
    })

    try {
      const winner = await Promise.any(runners)
      for (const [key, ctrl] of controllers.entries()) {
        if (key !== winner.key) {
          bestEffort('channels.abortLoser', () => ctrl.abort())
        }
      }
      circuitSuccess(circuitStates, winner.key)
      return {
        ok: true,
        description: winner.description,
        channel: winner.channel,
        attempts,
        keyUsed: winner.keyUsed,
        usage: winner.usage,
      }
    } catch {
      for (const ctrl of controllers.values()) {
        bestEffort('channels.abortFailedRace', () => ctrl.abort())
      }
      return { ok: false, reason: 'all channels failed', attempts }
    }
  }

  for (const channel of channels) {
    const key = channelKey(channel)
    if (isCircuitOpen(circuitStates, key)) {
      attempts.push({channel: key, skipped: 'circuit-open'})
      continue
    }
    const expiresAt = cooldowns.get(key) || 0
    if (Date.now() < expiresAt) {
      attempts.push({channel: key, skipped: 'cooldown'})
      continue
    }
    const t0 = Date.now()
    const attempt = await runChannel(channel, {
      bytes: ctx.bytes,
      contentType: ctx.contentType,
      prompt: ctx.prompt,
      model: ctx.model,
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      detail: ctx.detail,
      stream: ctx.stream,
      keysFromEnv: ctx.keysFromEnv,
      llm: ctx.llm,
      attachments: ctx.attachments,
      visionSelection: ctx.visionSelection,
      collectText: ctx.collectText,
    })
    recordLatency(latencies, key, Date.now() - t0)
    // #98: tag each read with the key/quota it spent.
    const entry = {channel: key, ok: !!attempt.ok, reason: attempt.reason, status: attempt.status}
    if (attempt.ok && attempt.keyUsed) entry.key = attempt.keyUsed
    if (attempt.ok) entry.code = attempt.code
    attempts.push(entry)
    if (attempt.ok) {
      circuitSuccess(circuitStates, key)
      return {ok: true, description: attempt.description, channel, attempts, keyUsed: attempt.keyUsed, usage: attempt.usage}
    }
    circuitFailure(circuitStates, key)
    if (ctx.cooldownMs > 0) {
      cooldowns.set(key, Date.now() + ctx.cooldownMs)
    }
  }
  return {ok: false, reason: 'all channels failed', attempts}
}

export function channelKey(channel) {
  if (!channel) return '?'
  const t = channel.type || '?'
  if (t === 'dsh-catalog') return 'dsh-catalog:' + (channel.provider || '') + '/' + (channel.model || '')
  if (t === 'ollama') return 'ollama:' + (channel.baseURL || 'http://localhost:11434/v1') + '/' + (channel.model || '')
  if (t === 'openai-compatible') return 'openai-compatible:' + (channel.baseURL || '') + '/' + (channel.model || '')
  if (t === 'custom') return 'custom:' + (channel.baseURL || '') + '/' + (channel.model || '')
  if (t === 'webhook') return 'webhook:' + (channel.baseURL || channel.url || '')
  if (t === 'vllm' || t === 'sglang') return t + ':' + (channel.baseURL || '') + '/' + (channel.model || '')
  return t + ':?'
}

// Circuit breaker (#129): 3 consecutive failures → open 5 min → half-open → probe.
const CIRCUIT_OPEN_MS = 5 * 60 * 1000
const CIRCUIT_FAIL_THRESHOLD = 3

export function getCircuitState(states, key) {
  if (!states.has(key)) states.set(key, { failures: 0, state: 'closed', openUntil: 0 })
  return states.get(key)
}

export function circuitSuccess(states, key) {
  const s = getCircuitState(states, key)
  s.failures = 0
  s.state = 'closed'
  s.openUntil = 0
}

export function circuitFailure(states, key) {
  const s = getCircuitState(states, key)
  s.failures++
  if (s.failures >= CIRCUIT_FAIL_THRESHOLD) {
    s.state = 'open'
    s.openUntil = Date.now() + CIRCUIT_OPEN_MS
  }
}

export function isCircuitOpen(states, key) {
  const s = getCircuitState(states, key)
  if (s.state === 'closed') return false
  if (s.state === 'half-open') return false
  if (Date.now() >= s.openUntil) {
    s.state = 'half-open'
    return false
  }
  return true
}

// Latency tracking (#127): rolling window of last 10 calls per channel.
const LATENCY_WINDOW = 10

export function recordLatency(latencies, key, ms) {
  if (!latencies.has(key)) latencies.set(key, [])
  const arr = latencies.get(key)
  arr.push(ms)
  if (arr.length > LATENCY_WINDOW) arr.shift()
}

export function getAvgLatency(latencies, key) {
  const arr = latencies.get(key)
  if (!arr || arr.length === 0) return Infinity
  return arr.reduce((a, b) => a + b, 0) / arr.length
}

export function getSortedChannels(channels, ctx) {
  const latencies = ctx.latencies instanceof Map ? ctx.latencies : new Map()
  const circuitStates = ctx.circuitStates instanceof Map ? ctx.circuitStates : new Map()
  const cooldowns = ctx.cooldowns instanceof Map ? ctx.cooldowns : new Map()
  const now = Date.now()

  const scored = channels.map(ch => {
    const key = channelKey(ch)
    const circuit = getCircuitState(circuitStates, key)
    const cooldownUntil = cooldowns.get(key) || 0
    const isCooling = now < cooldownUntil
    const isOpen = circuit.state === 'open' && now < circuit.openUntil
    const avg = getAvgLatency(latencies, key)
    let bucket = 0
    if (isCooling) bucket = 1
    if (isOpen) bucket = 2
    return { channel: ch, key, bucket, avg }
  })

  scored.sort((a, b) => {
    if (a.bucket !== b.bucket) return a.bucket - b.bucket
    return a.avg - b.avg
  })

  return scored.map(s => s.channel)
}
