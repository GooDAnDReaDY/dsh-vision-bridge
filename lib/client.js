function bestEffortClient(label, fn, fallback = undefined) {
  try {
    const res = typeof fn === 'function' ? fn() : fn
    if (res && typeof res.catch === 'function') {
      return res.catch((err) => {
        if (typeof console !== 'undefined' && console.debug) {
          console.debug(`[dsh-vision-bridge:client] bestEffort (${label}) caught:`, err?.message || err)
        }
        return fallback
      })
    }
    return res
  } catch (err) {
    if (typeof console !== 'undefined' && console.debug) {
      console.debug(`[dsh-vision-bridge:client] bestEffort (${label}) caught:`, err?.message || err)
    }
    return fallback
  }
}

// dsh-vision-bridge — browser (client) half.
//
// Settings card: a "Vision" entry with a dropdown of vision models. Images attached to a conversation are described automatically at the
// agent boundary by the host half, so no composer action is needed here.
// State is fetched and persisted via the host's /dsh-vision-bridge API, so the
// card is self-contained and does not depend on the settings-scope machinery.
//
// Localization: the plugin registers its own en/ru dictionaries with the DSH
// locale service (ctx.locale.register) and resolves the "active" locale
// through ctx.locale.getSnapshot().active + ctx.locale.subscribe() via
// React.useSyncExternalStore, so the UI switches language live whenever the
// DSH UI locale changes (Settings → Language). Browser language is used only
// as a fallback when the locale service is unavailable.

window.__ModuleLoader__.load({
  id: '@goodandready/dsh-vision-bridge',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    let react = require('react')
    let react_jsx_runtime = require('react/jsx-runtime')

    // #111: core chevron icon with a safe fallback (unprotected require would
    // crash the whole client half if the primitives package is absent).
    let ChevronIcon = null
    try {
      const primitives = require('@deepseek-ai/dsh-client-ui-primitives')
      ChevronIcon = primitives && primitives.IconChevronDownOutline14
    } catch (noPrimitives) {
      ChevronIcon = null
    }
    const FallbackChevron = () =>
      react.createElement('svg', {
        width: 14, height: 14, viewBox: '0 0 14 14', 'aria-hidden': 'true',
        style: { display: 'block' },
      },
        react.createElement('path', {
          d: 'M3 5l4 4 4-4', fill: 'none', stroke: 'currentColor',
          strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
        }),
      )
    const Chevron = ChevronIcon || FallbackChevron

    // #226: unified UI toolkit — error boundary, slot-registration retry and
    // status badges, patterns adopted from the dsh-clinebot reference card.
    function createErrorBoundary(name) {
      if (!react || typeof react.Component !== 'function') {
        return function NoopBoundary(props) { return props?.children || null }
      }
      return class ErrorBoundary extends react.Component {
        constructor(props) { super(props); this.state = { hasError: false, error: null } }
        static getDerivedStateFromError(error) { return { hasError: true, error } }
        componentDidCatch(error, errorInfo) { console.error('[dsh-vision-bridge] ' + name + ' render error:', error, errorInfo) }
        render() {
          if (this.state.hasError) {
            return react.createElement('div', { className: 'vbr', style: { padding: '14px 16px' } },
              react.createElement('div', { className: 'err', style: { fontWeight: 600, marginBottom: '6px' } }, '⚠️ ' + name + ' UI error:'),
              react.createElement('div', { style: { fontSize: '12px', wordBreak: 'break-all' } }, String(this.state.error?.message || this.state.error)),
              react.createElement('button', { type: 'button', style: { marginTop: '10px' }, onClick: () => this.setState({ hasError: false, error: null }) }, 'Retry'),
            )
          }
          return this.props?.children || null
        }
      }
    }
    function registerSlotWhenReady(ctx, slotName, registerFn, attempts) {
      let left = attempts || 20
      let uninject = null
      const tick = () => {
        try {
          const slots = ctx.get ? ctx.get('slots') : ctx.slots
          if (slots && typeof slots.inject === 'function' && typeof slots.register === 'function') {
            try { uninject = registerFn(slots); return } catch (err) {
              console.warn('[dsh-vision-bridge] failed to register slot ' + slotName + ':', err && err.message)
              return
            }
          }
          if (--left > 0) setTimeout(tick, 500)
          else console.warn('[dsh-vision-bridge] slot ' + slotName + ' never became available')
        } catch (err) {
          console.warn('[dsh-vision-bridge] slot ' + slotName + ' probe failed:', err && err.message)
        }
      }
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => {
          tick()
          return () => {
            if (typeof uninject === 'function') {
              try { uninject() } catch (err) { if (typeof console !== 'undefined' && console.debug) console.debug(err);
              /* bestEffort slot uninject */
            }
            }
          }
        }, 'dsh-vision-bridge: slot ' + slotName)
      } else {
        tick()
      }
    }
    function badge(kind, text) {
      return react.createElement('span', { className: 'vbr-badge' + (kind ? ' vbr-badge-' + kind : '') }, text)
    }

    // ---------------------------------------------------------------- css
    // #226: unified with the dsh-clinebot reference card — section metrics
    // (18px/20px padding, gap 14, 16px/600 title), status badges, 36px inputs
    // on bg-layer-2 with brand focus ring, state-token toast.
    const css =
      '.vbr{display:flex;flex-direction:column;gap:14px;padding:18px 20px;color:var(--dsw-alias-label-primary);max-width:620px}' +
      '.vbr h2{font-size:16px;font-weight:600;margin:0}' +
      '.vbr p{margin:0;font-size:13px;line-height:1.45}' +
      '.vbr .hint{color:var(--dsw-alias-label-secondary)}' +
      '.vbr .err{color:var(--dsw-alias-state-error-primary)}' +
      '.vbr .ok{color:var(--dsw-alias-state-success-primary)}' +
      '.vbr label{font-size:13px;font-weight:500;display:block;margin-bottom:4px}' +
      '.vbr select, .vbr input[type=text], .vbr input[type=number]{width:100%;border:1px solid var(--dsw-alias-border-l2);font:inherit;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border-radius:8px;padding:0 12px;font-size:13px;height:36px;box-sizing:border-box;color-scheme:light dark}' +
      '.vbr select:focus, .vbr input:focus{outline:none;border-color:var(--dsw-alias-state-brand-primary)}' +
      '.vbr .row{display:flex;gap:8px;align-items:center;margin-top:8px}' +
      '.vbr-chan{border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:10px 12px;margin-top:8px;display:flex;flex-direction:column;gap:6px}' +
      '.vbr-unsaved-banner{display:flex;align-items:center;justify-content:space-between;padding:8px 12px;margin-bottom:12px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-size:13px}' +
      '.vbr-unsaved-hint{color:var(--dsw-alias-label-secondary);font-weight:500}' +
      '.vbr-page{padding:0}' +
      '.vbr-card{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);border-radius:12px;list-style:none}' +
      '.vbr-card-header{appearance:none;width:100%;font:inherit;color:inherit;text-align:left;cursor:pointer;background:0 0;border:0;border-radius:12px;display:flex;align-items:center;gap:12px;padding:16px 20px}' +
      '.vbr-card-name{color:var(--dsw-alias-label-primary);font-size:16px;font-weight:600;line-height:1.4}' +
      '.vbr-card-description{display:block;color:var(--dsw-alias-label-secondary);font-size:13px;margin-top:2px}' +
      '.vbr-card-chevron{margin-left:auto;flex:none;color:var(--dsw-alias-label-tertiary);transition:transform .16s}' +
      '.vbr-card-open .vbr-card-chevron{transform:rotate(180deg)}' +
      '.vbr-body{border-top:1px solid var(--dsw-alias-border-l2);margin:0 20px;padding-bottom:12px}' +
      '.vbr-field{display:flex;flex-direction:column;gap:6px;padding:12px 0}' +
      '.vbr button, .vbr select, .vbr input[type=text], .vbr input[type=number]{appearance:none;font:inherit;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:0 12px;font-size:13px;color-scheme:light dark}' +
      '.vbr button, .vbr select{height:36px;cursor:pointer}' +
      '.vbr button:focus-visible, .vbr select:focus-visible{outline:none;border-color:var(--dsw-alias-state-brand-primary)}' +
      '.vbr button.primary{border-color:transparent;background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-3)}' +
      '.vbr button:disabled{opacity:.5;cursor:default}' +
      '.vbr input[type=text], .vbr input[type=number]{height:36px}' +
      '.vbr-input-btn{display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 8px;font-size:12px;font-weight:500;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-input-major);color:var(--dsw-alias-label-secondary);cursor:pointer;transition:all .15s;white-space:nowrap;user-select:none}' +
      '.vbr-input-btn:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-3)}' +
      '.vbr-input-btn.active{color:var(--dsw-alias-brand-primary, var(--dsw-alias-state-brand-primary));border-color:var(--dsw-alias-brand-primary, var(--dsw-alias-state-brand-primary))}' +
      '.vbr-badge{font-size:12px;padding:3px 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);display:inline-flex;align-items:center;gap:5px;font-weight:500}' +
      '.vbr-badge-ok{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary);background:var(--dsw-alias-state-success-bg, var(--dsw-alias-bg-layer-2))}' +
      '.vbr-badge-warn{border-color:var(--dsw-alias-state-warning-primary);color:var(--dsw-alias-state-warning-primary);background:var(--dsw-alias-state-warning-bg, var(--dsw-alias-bg-layer-2))}' +
      '.vbr-badge-bad{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-state-error-bg, var(--dsw-alias-bg-layer-2))}' +
      '.vbr-badge-neutral{color:var(--dsw-alias-label-secondary)}' +
      '.vbr-toast{position:fixed;bottom:80px;right:24px;z-index:99999;padding:10px 18px;border-radius:8px;font-size:13px;font-weight:500;box-shadow:var(--dsw-alias-shadow-l2, 0 4px 16px var(--dsw-alias-border-l1));transition:all 0.3s;color:var(--dsw-alias-bg-layer-3)}' +
      '.vbr-toast-ok{background:var(--dsw-alias-state-success-primary)}' +
      '.vbr-toast-err{background:var(--dsw-alias-state-error-primary)}'
    const tagId = 'dsh-vision-bridge/settings-card.module.css'
    if (typeof document !== 'undefined' && document.querySelector('style[data-plugin-css=' + JSON.stringify(tagId) + ']') === null) {
      const tag = document.createElement('style')
      // Canonical ownership marker (#209): neighbor-plugin cleanups and HMR
      // sweep document.head for <style> tags and keep only known
      // data-dsh-plugin labels. Legacy attrs kept for older cores.
      tag.dataset.dshPlugin = 'dsh-vision-bridge'
      tag.dataset.plugin = 'dsh-vision-bridge'
      tag.dataset.pluginCss = tagId
      tag.textContent = css
      document.head.appendChild(tag)
    }

    // -------------------------------------------------------------- i18n
    const NS = 'dsh-vision-bridge'
    // Plugins page row seat (DSH 0.1.6-alpha.2): key = '<package name>#<row id>'.
    const PKG = '@goodandready/dsh-vision-bridge'
    const ROW_ID = 'dsh-vision-bridge'
    const ROW_CONFIG_KEY = PKG + '#' + ROW_ID

    const en = {
    updater_title: 'Plugin Version & Updates',
    updater_current: 'Current Version',
    updater_latest: 'Latest Version',
    updater_checking: 'Checking…',
    updater_check: 'Check for Updates',
    updater_updating: 'Updating…',
    updater_update_now: 'Update to v{version}',
    updater_up_to_date: 'Plugin is up to date',
    updater_failed: 'Update check failed',
    updater_success: 'Update successful. Please restart DSH.',
      title: 'Vision',
      subtitle: 'Images in chat are processed by the vision model you choose here. Leave both fields empty to auto-pick the first vision-capable model from the catalog.',
      provider: 'Vision provider',
      model: 'Vision model',
      auto: 'Auto',
      save: 'Save',
      saving: 'Saving…',
      saved: 'Saved',
      notPersisted: 'Channels saved in memory only (persistence unavailable)',
      reset: 'Reset (auto)',
      failed: 'Failed to load/save',
      reqBoth: 'Pick both provider and model, or leave both empty for auto',
      modelInvalid: 'Model does not accept images',
      current: 'Current: {provider} / {model}',
      currentAuto: 'Auto (auto-pick)',
      noVisionModels: 'No vision models in the catalog (input: [text, image]) — add one in Settings → Models.',
      loading: '…',
      mode: 'Mode',
      modeHybrid: 'Hybrid (auto-rewrite + tools)',
      modeLlm: 'LLM only (auto-rewrite, tools still available)',
      modeTools: 'Tools only (no auto-rewrite, model must call describe_image)',
      describeStrategy: 'Describe strategy',
      strategyAuto: 'Auto (use vision LLM)',
      strategyLlm: 'Vision LLM',
      strategyOcrLocal: 'Local OCR (reserved)',
      strategyCacheOnly: 'Cache only (no network)',
      escalation: 'Escalation',
      escalationSimple: 'Simple only (one pass)',
      escalationAuto: 'Auto-escalate (second pass on complex images)',
      advanced: 'Advanced',
      secRouting: 'Routing',
      secImage: 'Image quality',
      bench_btn: 'Bench',
      pdf_converting: '📄 Converting PDF pages…',
      pdf_loaded: '✅ Loaded {count} PDF pages',
      pdf_error: '❌ PDF error: {error}',
      pdf_button: '📄 +PDF',
      pdf_upload_title: 'Upload and convert a PDF document',
      mode_hybrid_title: 'Vision: Hybrid (auto description + tools)',
      mode_llm_title: 'Vision: LLM (auto description only)',
      mode_tools_title: 'Vision: Tools (tool calls only)',
      mode_click_to_switch: ' — click to switch',
      lightbox_preview: 'Preview',
      lightbox_close: 'Close',
      attachments: 'Attachments',
      attachmentsHint: 'How many images one attach call may publish, and whether the bridge tools are hidden from chat models that already see images.',
      attachMaxItems: 'Max attachments per call',
      attachMaxItemsRange: 'Attachments per call must be a whole number between 1 and 32',
      hideRedundantTools: 'Hide bridge tools on vision models',
      channels: 'Channels',
      channelsHint: 'Extra vision endpoints (OpenAI-compatible, Ollama, custom). Empty — auto-pick from catalog.',
      addChannel: 'Add channel',
      remove: 'Remove',
      testVision: 'Test vision',
      testing: 'Testing…',
      testOk: 'OK ({ms}ms)',
      testFail: 'Failed: {err}',
      type: 'Type',
      baseURL: 'Base URL',
      apiKey: 'API key',
      model: 'Model',
      protocol: 'Protocol',
      protocolOpenaiChat: 'openai-chat',
      protocolOpenaiResponses: 'openai-responses',
      requestTemplate: 'Request template',
      responsePath: 'Response path',
      keyOk: 'key OK',
      keyMissing: 'no key',
      keyHidden: 'unknown',
      empty: '-',
      filterProviders: 'Filter providers…',
      bench: 'Bench',
      vllm: 'vLLM',
      sglang: 'SGLang',
      jsonrpc: 'JSON-RPC',
      protocol: 'Protocol',
      method: 'Method',
      freeProviders: 'Free providers',
      autoDiscoverOllama: 'Auto-discover Ollama models',
      channelOrderMode: 'Channel order',
      deskew: 'Deskew images',
      enhanceImage: 'Enhance image quality',
      selfCheck: 'Visual self-check',
      consensus: 'Multi-model consensus (hallucination filter)',
      maskPII: 'Mask PII in prompts',
      maskSystemPaths: 'Mask paths/IP in responses',
      stripEXIF: 'Strip EXIF metadata',
      security: 'Security',
      channelOrderManual: 'Manual',
      channelOrderAutoLatency: 'By latency',
      imageMaxWidth: 'Max width (px)',
      imageMaxHeight: 'Max height (px)',
      imageQuality: 'Quality (1-100)',
      circuitState: 'Circuit',
      circuitOpen: 'Blocked',
      circuitHalfOpen: 'Testing',
      telemetry: 'Channel Telemetry',
      telemetryHint: 'Real-time channel latency (RTT), request volume, and health status.',
      latency: 'Latency',
      requests: 'Requests',
      successRate: 'Success rate',
      healthy: 'Healthy',
      degraded: 'Degraded',
      offline: 'Offline',
      qualityAnalysis: 'Image Quality & Blur Detection',
      qualityAnalysisHint: 'Deterministic sharpness (Laplacian variance) and color palette extraction.',
      pixelDiff: 'Pixel Diff Comparison',
      pixelDiffHint: 'Exact pixel-level UI before/after change tracking.',
      composerButtons: 'Input composer buttons',
      showVisionModeButton: 'Show Vision mode button in input bar',
      showPdfButton: 'Show +PDF button in input bar',
      unsaved: 'Unsaved changes',
      unsavedBanner: 'You have unsaved changes. Click Save to apply.',
      unsavedComposerHint: 'Button visibility changes are not saved yet. Click Save to persist across restarts.',
      starCta: '⭐ Star on GitHub',

    }
    
    const zh = {
    updater_title: '插件版本与在线更新',
    updater_current: '当前版本',
    updater_latest: '最新版本',
    updater_checking: '正在检查…',
    updater_check: '检查更新',
    updater_updating: '正在更新…',
    updater_update_now: '立即更新至 v{version}',
    updater_up_to_date: '已是最新版本',
    updater_failed: '检查更新失败',
    updater_success: '更新成功，请重启 DSH。',
      title: '视觉 (Vision)',
      subtitle: '聊天中的图片将由您在此处选择的视觉模型处理。若两项均留空，则自动从目录中选择首个具备视觉能力的模型。',
      provider: '视觉服务商',
      model: '视觉模型',
      auto: '自动',
      mode: '工作模式',
      modeHybrid: '混合模式 (推荐)',
      modeLlm: '仅大模型 (重写)',
      modeTools: '仅工具 (纯调用)',
      describeStrategy: '描述策略',
      describeAuto: '自动',
      describeFast: '快速描述',
      describeDeep: '深度解析',
      escalation: '升级策略',
      escalationSimpleOnly: '仅简单升级',
      escalationAlwaysFull: '始终完整解析',
      save: '保存配置',
      saved: '已保存',
      notPersisted: '通道仅保存在内存中（持久化不可用）',
      saving: '保存中…',
      attachments: '附件与工具',
      attachmentsHint: '单次调用允许发布的最大图片数，以及是否向原生支持视觉的模型隐藏桥接工具。',
      attachMaxItems: '单次调用最大附件数',
      attachMaxItemsRange: '单次调用附件数必须是 1 到 32 之间的整数',
      hideRedundantTools: '向视觉模型隐藏多余桥接工具',
      channels: '通道配置',
      channelsHint: '额外视觉端点 (兼容 OpenAI, Ollama, 自定义)。留空则自动从目录中选择。',
      addChannel: '添加通道',
      remove: '删除',
      testVision: '测试连通性',
      testing: '测试中…',
      testOk: '正常 ({ms}ms)',
      testFail: '失败: {err}',
      type: '类型',
      baseURL: 'API 地址',
      apiKey: 'API 密钥',
      model: '模型名称',
      protocol: '协议',
      protocolOpenaiChat: 'openai-chat',
      protocolOpenaiResponses: 'openai-responses',
      requestTemplate: '请求模板',
      responsePath: '响应提取路径',
      keyOk: '密钥正常',
      keyMissing: '缺少密钥',
      keyHidden: '已脱敏',
      empty: '无配置',
      filterProviders: '筛选服务商…',
      bench: '基准压测',
      vllm: 'vLLM',
      sglang: 'SGLang',
      jsonrpc: 'JSON-RPC',
      method: '请求方法',
      freeProviders: '免费服务商',
      autoDiscoverOllama: '自动发现 Ollama 模型',
      channelOrderMode: '通道优选顺序',
      deskew: '图像自动纠偏',
      enhanceImage: '画质增强优化',
      selfCheck: '视觉自检验证',
      consensus: '多模型交叉共识 (防幻觉过滤)',
      maskPII: '提示词脱敏 (屏蔽个人信息)',
      maskSystemPaths: '响应脱敏 (屏蔽本地路径与IP)',
      stripEXIF: '移除 EXIF 隐私元数据',
      security: '安全与隐私',
      channelOrderManual: '手动顺序',
      channelOrderAutoLatency: '按时延自动优选',
      imageMaxWidth: '最大宽度 (px)',
      imageMaxHeight: '最大高度 (px)',
      imageQuality: '压缩质量 (1-100)',
      circuitState: '熔断状态',
      circuitOpen: '已阻断',
      circuitHalfOpen: '探测恢复中',
      telemetry: '通道实时遥测',
      telemetryHint: '各通道实时往返时延 (RTT)、请求吞吐量与健康状态监控。',
      latency: '时延',
      requests: '请求数',
      successRate: '成功率',
      healthy: '正常',
      degraded: '高时延',
      offline: '离线',
      qualityAnalysis: '画质分析与模糊检测',
      qualityAnalysisHint: '基于拉普拉斯方差的边缘锐度分析与 5 色主色调提取。',
      pixelDiff: '像素级差异对比',
      pixelDiffHint: '界面修改前后精确像素级对比与变更范围检测。',
      reset: '重置 (自动)',
      failed: '加载/保存失败',
      reqBoth: '请同时选择服务商和模型，或均留空以自动选择',
      modelInvalid: '模型不支持图像输入',
      current: '当前: {provider} / {model}',
      currentAuto: '自动 (自动选择)',
      noVisionModels: '目录中没有视觉模型 (输入: [text, image]) — 请在 设置 → 模型 中添加。',
      loading: '…',
      strategyAuto: '自动 (使用视觉大模型)',
      strategyLlm: '视觉大模型',
      strategyOcrLocal: '本地 OCR (保留)',
      strategyCacheOnly: '仅缓存 (无网络)',
      escalationSimple: '仅简易 (单次处理)',
      escalationAuto: '自动升级 (复杂图像二次处理)',
      advanced: '高级设置',
      secRouting: '路由策略',
      secImage: '画质设置',
      bench_btn: '基准测试',
      pdf_converting: '📄 正在转换 PDF 页面…',
      pdf_loaded: '✅ 已加载 {count} 个 PDF 页面',
      pdf_error: '❌ PDF 错误: {error}',
      pdf_button: '📄 +PDF',
      pdf_upload_title: '上传并转换 PDF 文档',
      mode_hybrid_title: '视觉: 混合模式 (自动描述 + 工具调用)',
      mode_llm_title: '视觉: 大模型模式 (仅自动描述)',
      mode_tools_title: '视觉: 工具模式 (仅工具调用)',
      mode_click_to_switch: ' — 点击切换',
      lightbox_preview: '图片预览',
      lightbox_close: '关闭',
      composerButtons: '输入框快捷按钮',
      showVisionModeButton: '在输入框显示 Vision 模式切换按钮',
      showPdfButton: '在输入框显示 +PDF 上传按钮',
      unsaved: '未保存更改',
      unsavedBanner: '存在未保存的配置更改，请点击保存生效。',
      unsavedComposerHint: '按钮可见性已更改但尚未保存，请点击保存以在重启后保持生效。',
      starCta: '⭐ GitHub 加星',
    }

    function useActiveLocale(ctx) {
      return react.useSyncExternalStore(
        react.useMemo(() => (cb) => {
          const loc = ctx && (ctx.get ? ctx.get('locale') : ctx.locale)
          return loc && typeof loc.subscribe === 'function' ? loc.subscribe(cb) : () => {}
        }, [ctx]),
        react.useCallback(() => {
          const loc = ctx && (ctx.get ? ctx.get('locale') : ctx.locale)
          if (loc && typeof loc.getSnapshot === 'function') {
            const active = loc.getSnapshot().active
            if (typeof active === 'string' && active) return active
          }
          return typeof navigator !== 'undefined' ? String(navigator.language || '').slice(0, 2) : ''
        }, [ctx]),
        () => 'en'
      )
    }

    function makeT(DICT, fallbackKeys, activeLang, slotT) {
      let lang = activeLang
      let customT = slotT
      let dict = DICT
      let fb = fallbackKeys

      if (typeof DICT === 'string') {
        lang = DICT
        dict = null
      }
      if (typeof fallbackKeys === 'function') {
        customT = fallbackKeys
        fb = null
      } else if (typeof activeLang === 'function') {
        customT = activeLang
        lang = typeof DICT === 'string' ? DICT : null
      }

      const isZh = (typeof lang === 'string' && lang.toLowerCase().startsWith('zh'))
      const resolvedDict = isZh ? zh : (typeof dict === 'object' && dict ? dict : en)
      const resolvedFb = typeof fb === 'object' && fb ? fb : en

      return (key, vars) => {
        if (typeof customT === 'function') {
          try {
            const val = customT(key, vars)
            if (val !== undefined && val !== null && val !== '' && val !== key) {
              return val
            }
          } catch (err) { if (typeof console !== 'undefined' && console.debug) console.debug(err);
            /* bestEffort slot translation */
          }
        }
        let s = (resolvedDict && resolvedDict[key]) || (resolvedFb && resolvedFb[key]) || (en && en[key]) || key
        if (vars && typeof s === 'string') {
          for (const k of Object.keys(vars)) {
            s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k]))
          }
        }
        return s
      }
    }

    // -------------------------------------------------------------- helpers
    async function api(method, body) {
      const res = await fetch('/dsh-vision-bridge/config', {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
      })
      let data = null
      data = await bestEffortClient('client.parseJson', () => res.json(), {})
      return { ok: res.ok, status: res.status, data }
    }
    async function fetchModels() {
      try {
        const res = await fetch('/dsh-vision-bridge/models', { cache: 'no-store' })
        if (!res.ok) return []
        const data = await res.json()
        const all = (data && Array.isArray(data.models)) ? data.models : []
        return all
      } catch { return [] }
    }

    // -------------------------------------------------------------- component

    function UpdaterBlock({ t }) {
      const [status, setStatus] = react.useState(null)
      const [loading, setLoading] = react.useState(false)
      const [updating, setUpdating] = react.useState(false)
      const [feedback, setFeedback] = react.useState({ text: '', ok: true })

      const checkUpdate = react.useCallback(async () => {
        setLoading(true)
        setFeedback({ text: '', ok: true })
        try {
          const res = await fetch('/api/dsh-vision-bridge/update', {
            headers: { accept: 'application/json' },
            cache: 'no-store',
          })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const data = await res.json()
          setStatus(data)
        } catch (e) {
          setFeedback({ text: `${t('updater_failed')}: ${e?.message || String(e)}`, ok: false })
        } finally {
          setLoading(false)
        }
      }, [t])

      const onUpdateNow = async () => {
        if (!status?.latestVersion) return
        setUpdating(true)
        setFeedback({ text: '', ok: true })
        try {
          const res = await fetch('/api/dsh-vision-bridge/update', {
            method: 'POST',
            headers: {
              'x-dsh-plugin-update': '1',
              'content-type': 'application/json',
            },
          })
          const data = await res.json()
          if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`)
          setStatus(data)
          setFeedback({ text: t('updater_success'), ok: true })
        } catch (e) {
          setFeedback({ text: e?.message || String(e), ok: false })
        } finally {
          setUpdating(false)
        }
      }

      react.useEffect(() => {
        checkUpdate()
      }, [checkUpdate])

      const currentVer = status?.currentVersion || '0.5.37'
      const latestVer = status?.latestVersion
      const updateAvailable = !!status?.updateAvailable && !!latestVer && latestVer !== currentVer

      return react_jsx_runtime.jsxs('div', {
        className: 'vbr-section vbr-updater-card',
        style: { marginTop: '16px', paddingTop: '12px', borderTop: '1px solid var(--dsw-alias-border-l2)' },
        children: [
          react_jsx_runtime.jsxs('div', {
            style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' },
            children: [
              react_jsx_runtime.jsx('strong', { style: { color: 'var(--dsw-alias-label-primary)' }, children: t('updater_title') }),
              react_jsx_runtime.jsx('button', {
                type: 'button',
                className: 'vbr-btn',
                disabled: loading || updating,
                onClick: checkUpdate,
                children: loading ? t('updater_checking') : t('updater_check'),
              }),
            ],
          }),
          react_jsx_runtime.jsxs('div', {
            style: { display: 'flex', alignItems: 'center', gap: '16px', fontSize: '12px' },
            children: [
              react_jsx_runtime.jsxs('div', {
                children: [
                  react_jsx_runtime.jsx('span', { style: { color: 'var(--dsw-alias-label-secondary)' }, children: t('updater_current') + ': ' }),
                  react_jsx_runtime.jsx('code', { style: { color: 'var(--dsw-alias-label-primary)' }, children: `v${currentVer}` }),
                ],
              }),
              latestVer
                ? react_jsx_runtime.jsxs('div', {
                    children: [
                      react_jsx_runtime.jsx('span', { style: { color: 'var(--dsw-alias-label-secondary)' }, children: t('updater_latest') + ': ' }),
                      react_jsx_runtime.jsx('code', {
                        style: { color: updateAvailable ? 'var(--dsw-alias-state-warning-primary)' : 'var(--dsw-alias-state-success-primary)' },
                        children: `v${latestVer}`,
                      }),
                    ],
                  })
                : null,
            ],
          }),
          updateAvailable
            ? react_jsx_runtime.jsxs('div', {
                style: { marginTop: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', background: 'var(--dsw-alias-state-warning-bg, var(--dsw-alias-bg-layer-2))', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-l1)' },
                children: [
                  react_jsx_runtime.jsx('span', { style: { fontSize: '12px', color: 'var(--dsw-alias-state-warning-primary)', fontWeight: 500 }, children: `New release available: v${latestVer}` }),
                  react_jsx_runtime.jsx('button', {
                    type: 'button',
                    className: 'primary',
                    disabled: updating,
                    onClick: onUpdateNow,
                    children: updating ? t('updater_updating') : t('updater_update_now').replace('{version}', latestVer),
                  }),
                ],
              })
            : null,
          feedback.text
            ? react_jsx_runtime.jsx('p', {
                className: feedback.ok ? 'ok' : 'err',
                style: { marginTop: '8px', fontSize: '12px' },
                children: feedback.text,
              })
            : null,
        ],
      })
    }

    function VisionSection(props) {
      const locale = (props && props.locale) || (props && props.lang) || ''
      const t = react.useMemo(() => makeT(locale, en, locale, props && props.t), [locale, props && props.t])
      const [models, setModels] = react.useState([])
      const [allModels, setAllModels] = react.useState([])
      const [err, setErr] = react.useState(null)
      const [loaded, setLoaded] = react.useState(false)
      const [provider, setProvider] = react.useState('')
      const [model, setModel] = react.useState('')
      const [providerFilter, setProviderFilter] = react.useState('')
      const [stats, setStats] = react.useState(null)
      const [bench, setBench] = react.useState(null)
      const [benching, setBenching] = react.useState(false)
      const [submittedProvider, setSubmittedProvider] = react.useState('')
      const [submittedModel, setSubmittedModel] = react.useState('')
      const [mode, setMode] = react.useState('hybrid')
      const [describeStrategy, setDescribeStrategy] = react.useState('auto')
      const [escalation, setEscalation] = react.useState('simple-only')
      const [submittedMode, setSubmittedMode] = react.useState('hybrid')
      const [submittedDescribeStrategy, setSubmittedDescribeStrategy] = react.useState('auto')
      const [submittedEscalation, setSubmittedEscalation] = react.useState('simple-only')
      const [channels, setChannels] = react.useState([])
      const [probe, setProbe] = react.useState([])
      const [channelOrderMode, setChannelOrderMode] = react.useState('manual')
      const [submittedChannelOrderMode, setSubmittedChannelOrderMode] = react.useState('manual')
      const [maskPII, setMaskPII] = react.useState(false)
      const [submittedMaskPII, setSubmittedMaskPII] = react.useState(false)
      const [maskSystemPaths, setMaskSystemPaths] = react.useState(false)
      const [submittedMaskSystemPaths, setSubmittedMaskSystemPaths] = react.useState(false)
      const [stripEXIF, setStripEXIF] = react.useState(false)
      const [submittedStripEXIF, setSubmittedStripEXIF] = react.useState(false)
      const [deskew, setDeskew] = react.useState(false)
      const [submittedDeskew, setSubmittedDeskew] = react.useState(false)
      const [enhanceImage, setEnhanceImage] = react.useState(false)
      const [submittedEnhanceImage, setSubmittedEnhanceImage] = react.useState(false)
      const [selfCheck, setSelfCheck] = react.useState(true)
      const [consensus, setConsensus] = react.useState(false)
      const [submittedConsensus, setSubmittedConsensus] = react.useState(false)
      const [submittedSelfCheck, setSubmittedSelfCheck] = react.useState(true)
      const [imageMaxWidth, setImageMaxWidth] = react.useState(1920)
      const [submittedImageMaxWidth, setSubmittedImageMaxWidth] = react.useState(1920)
      const [imageMaxHeight, setImageMaxHeight] = react.useState(1080)
      const [submittedImageMaxHeight, setSubmittedImageMaxHeight] = react.useState(1080)
      const [imageQuality, setImageQuality] = react.useState(80)
      const [submittedImageQuality, setSubmittedImageQuality] = react.useState(80)
      const [attachMaxItems, setAttachMaxItems] = react.useState(8)
      const [submittedAttachMaxItems, setSubmittedAttachMaxItems] = react.useState(8)
      const [hideRedundantTools, setHideRedundantTools] = react.useState(true)
      const [submittedHideRedundantTools, setSubmittedHideRedundantTools] = react.useState(true)
      const [showVisionModeButton, setShowVisionModeButton] = react.useState(true)
      const [submittedShowVisionModeButton, setSubmittedShowVisionModeButton] = react.useState(true)
      const [showPdfButton, setShowPdfButton] = react.useState(true)
      const [submittedShowPdfButton, setSubmittedShowPdfButton] = react.useState(true)
      const [status, setStatus] = react.useState(null)
      const [saving, setSaving] = react.useState(false)
      const [testing, setTesting] = react.useState(false)
      const [testResult, setTestResult] = react.useState(null)

      const load = async () => {
        try {
          const [cfg, list, ch] = await Promise.all([api('GET'), fetchModels(), fetch('/dsh-vision-bridge/channels', { cache: 'no-store' }).then((r) => r.json().catch(() => ({})))])
          setAllModels(list)
          setModels(list)
          const d = cfg.data || {}
          const p = d.provider || ''
          const m = d.model || ''
          const md = d.mode || 'hybrid'
          const ds = d.describeStrategy || 'auto'
          const esc = d.escalation || 'simple-only'
          const com = d.channelOrderMode || 'manual'
          const pii = !!d.maskPII
          const sp = !!d.maskSystemPaths
          const se = !!d.stripEXIF
          const dsk = !!d.deskew
          const enh = !!d.enhanceImage
          const sc = d.selfCheckEnabled !== false
          const cs = !!d.consensusEnabled
          const mw = d.imageMaxWidth || 1920
          const mh = d.imageMaxHeight || 1080
          const iq = d.imageQuality || 80
          const ami = Number(d.attachMaxItems) || 8
          const hrt = d.hideRedundantTools !== false

          setProvider(p); setSubmittedProvider(p)
          setModel(m); setSubmittedModel(m)
          setMode(md); setSubmittedMode(md)
          setDescribeStrategy(ds); setSubmittedDescribeStrategy(ds)
          setEscalation(esc); setSubmittedEscalation(esc)
          setChannelOrderMode(com); setSubmittedChannelOrderMode(com)
          setMaskPII(pii); setSubmittedMaskPII(pii)
          setMaskSystemPaths(sp); setSubmittedMaskSystemPaths(sp)
          setStripEXIF(se); setSubmittedStripEXIF(se)
          setDeskew(dsk); setSubmittedDeskew(dsk)
          setEnhanceImage(enh); setSubmittedEnhanceImage(enh)
          setSelfCheck(sc); setSubmittedSelfCheck(sc)
          setConsensus(cs); setSubmittedConsensus(cs)
          setImageMaxWidth(mw); setSubmittedImageMaxWidth(mw)
          setImageMaxHeight(mh); setSubmittedImageMaxHeight(mh)
          setImageQuality(iq); setSubmittedImageQuality(iq)
          setAttachMaxItems(ami); setSubmittedAttachMaxItems(ami)
          setHideRedundantTools(hrt); setSubmittedHideRedundantTools(hrt)
          const svmb = d.showVisionModeButton !== false && d.showModeButton !== false
          const spb = d.showPdfButton !== false
          setShowVisionModeButton(svmb)
          setSubmittedShowVisionModeButton(svmb)
          setShowPdfButton(spb)
          setSubmittedShowPdfButton(spb)

          if (Array.isArray(ch && ch.channels)) setChannels(ch.channels)
          if (Array.isArray(ch && ch.probe)) setProbe(ch.probe)
          setLoaded(true)
        } catch (e) {
          setErr(String((e && e.message) || e))
          setLoaded(true)
        }
      }
      react.useEffect(() => { load(); loadStats() }, [])

      // Reactive binding to configForms (#191)
      react.useEffect(() => {
        let off = null
        try {
          const scope = props?.ctx?.configForms && typeof props.ctx.configForms.get === 'function'
            ? props.ctx.configForms.get(NS)
            : null
          if (scope && typeof scope.subscribe === 'function') {
            off = scope.subscribe(() => {
              try {
                const s = scope.getSnapshot ? scope.getSnapshot() : null
                if (s && s.value) {
                  const v = s.value
                  if (typeof v.visionProvider === 'string') setProvider(v.visionProvider)
                  if (typeof v.visionModel === 'string') setModel(v.visionModel)
                  if (typeof v.mode === 'string') setMode(v.mode)
                  if (typeof v.showVisionModeButton === 'boolean') setShowVisionModeButton(v.showVisionModeButton)
                  else if (typeof v.showModeButton === 'boolean') setShowVisionModeButton(v.showModeButton)
                  if (typeof v.showPdfButton === 'boolean') setShowPdfButton(v.showPdfButton)
                }
              } catch (err) { if (typeof console !== 'undefined' && console.debug) console.debug('[dsh-vision-bridge:client] snapshot subscriber error:', err?.message || err) }
            })
          }
        } catch (err) { if (typeof console !== 'undefined' && console.debug) console.debug('[dsh-vision-bridge:client] subscribe error:', err?.message || err) }
        return () => { bestEffortClient('client.unsubscribe', () => off && off()) }
      }, [props?.ctx])


      const saveChannels = async () => {
        setSaving(true); setStatus(null)
        try {
          const res = await fetch('/dsh-vision-bridge/channels', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({channels}),
          })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status))
          if (Array.isArray(data.channels)) setChannels(data.channels)
          // refresh probe
          const pr = await fetch('/dsh-vision-bridge/channels', {cache: 'no-store'}).then((r) => r.json().catch(() => ({})))
          if (Array.isArray(pr && pr.probe)) setProbe(pr.probe)
          if (data && data.persisted === false) {
            setStatus({kind: 'err', msg: (data && data.error) || t('notPersisted')})
          } else {
            setStatus({kind: 'ok', msg: t('saved')})
          }
        } catch (e) {
          setStatus({kind: 'err', msg: String((e && e.message) || e) || t('failed')})
        } finally { setSaving(false) }
      }
      const runTest = async () => {
        setTesting(true); setTestResult(null)
        try {
          const res = await fetch('/dsh-vision-bridge/test', {method: 'POST'})
          const data = await res.json().catch(() => ({}))
          if (!res.ok || !(data && data.ok)) {
            const err = (data && (data.error || data.text)) || ('HTTP ' + res.status)
            setTestResult({ok: false, msg: t('testFail', {err: String(err)})})
            return
          }
          setTestResult({ok: true, msg: t('testOk', {ms: data.latencyMs})})
        } catch (e) {
          setTestResult({ok: false, msg: t('testFail', {err: String((e && e.message) || e)})})
        } finally { setTesting(false) }
      }
      const updateChannel = (i, patch) => {
        setChannels((prev) => prev.map((c, idx) => idx === i ? {...c, ...patch} : c))
      }
      const addChannel = (type) => {
        const seed = type === 'dsh-catalog' ? {type, provider: '', model: ''}
          : type === 'ollama' ? {type, baseURL: 'http://localhost:11434/v1', model: ''}
          : type === 'custom' ? {type, baseURL: '', model: '', requestTemplate: '', responsePath: ''}
          : {type, baseURL: '', model: ''}
        setChannels((prev) => [...prev, seed])
      }
      const removeChannel = (i) => {
        setChannels((prev) => prev.filter((_, idx) => idx !== i))
      }

      // Block B (0.3.6): provider filter, usageStats, bench, presets.
      const loadStats = async () => {
        await bestEffortClient('client.statsFetch', async () => { const r = await fetch('/dsh-vision-bridge/stats', { cache: 'no-store' }); setStats((await r.json().catch(() => ({}))).channels || {}) })
      }
      const runBench = async () => {
        setBenching(true); setBench(null)
        try {
          await bestEffortClient('client.benchFetch', async () => { const r = await fetch('/dsh-vision-bridge/bench', { method: 'POST' }); setBench((await r.json().catch(() => ({}))).channels || []) })
        } finally { setBenching(false) }
      }
      // #117: provider dropdown must only list providers that actually have a
      // vision-capable model — `models` is already filtered to vision-only,
      // so use it here too (was `allModels`, which let text-only providers in).
      const providers = Array.from(new Set(models.map((m) => String(m.provider))))
      const filteredProviders = providerFilter ? providers.filter((p) => p.toLowerCase().includes(providerFilter.toLowerCase())) : providers
      // Block 0.3.9 (#64): group providers into cloud/local/custom optgroups.
      const LOCAL_PROVIDERS = new Set(['ollama', 'lmstudio', 'llamacpp', 'vllm-local'])
      const CUSTOM_PROVIDERS = new Set(['custom', 'openai-compatible'])
      const providerKind = (p) => {
        const s = String(p).toLowerCase()
        if (LOCAL_PROVIDERS.has(s)) return 'local'
        if (CUSTOM_PROVIDERS.has(s) || s.includes('custom')) return 'custom'
        return 'cloud'
      }
      const grouped = { cloud: [], local: [], custom: [] }
      for (const p of filteredProviders) grouped[providerKind(p)].push(p)
      const groupLabels = { cloud: 'Cloud', local: 'Local', custom: 'Custom endpoints' }

      const dirty = provider !== submittedProvider
        || model !== submittedModel
        || mode !== submittedMode
        || describeStrategy !== submittedDescribeStrategy
        || escalation !== submittedEscalation
        || channelOrderMode !== submittedChannelOrderMode
        || maskPII !== submittedMaskPII
        || maskSystemPaths !== submittedMaskSystemPaths
        || stripEXIF !== submittedStripEXIF
        || deskew !== submittedDeskew
        || enhanceImage !== submittedEnhanceImage
        || selfCheck !== submittedSelfCheck
        || consensus !== submittedConsensus
        || imageMaxWidth !== submittedImageMaxWidth
        || imageMaxHeight !== submittedImageMaxHeight
        || imageQuality !== submittedImageQuality
        || attachMaxItems !== submittedAttachMaxItems
        || hideRedundantTools !== submittedHideRedundantTools
        || showVisionModeButton !== submittedShowVisionModeButton
        || showPdfButton !== submittedShowPdfButton
      const modelsForProvider = provider ? models.filter((m) => m.provider === provider) : []
      react.useEffect(() => {
        if (typeof props?.onDirtyChange === 'function') {
          props.onDirtyChange(dirty)
        }
      }, [dirty, props?.onDirtyChange])

      const save = async () => {
        if ((provider && !model) || (!provider && model)) {
          setStatus({ kind: 'err', msg: t('reqBoth') })
          return
        }
        // #288: validate before writing — the snapshot is updated only after
        // the route confirms the write, so an invalid value never persists.
        const cap = Number(attachMaxItems)
        if (!Number.isInteger(cap) || cap < 1 || cap > 32) {
          setStatus({ kind: 'err', msg: t('attachMaxItemsRange') })
          return
        }
        setSaving(true); setStatus(null)

        try {
          const res = await api('POST', { provider, model, mode, describeStrategy, escalation, channelOrderMode, imageMaxWidth, imageMaxHeight, imageQuality, attachMaxItems, hideRedundantTools, maskPII, maskSystemPaths, stripEXIF, deskew, enhanceImage, selfCheckEnabled: selfCheck, consensusEnabled: consensus, showVisionModeButton, showPdfButton })
          if (!res.ok) {
            const m = (res.data && (res.data.error || res.data.message)) || (res.status + '')
            throw new Error(typeof m === 'string' ? m : JSON.stringify(m))
          }
          // #288: the settings snapshot is updated only after the route confirms
          // the write, so a rejected value can never reach the snapshot.
          const scope = props?.ctx?.configForms && typeof props.ctx.configForms.get === 'function'
            ? props.ctx.configForms.get(NS)
            : null
          if (scope && typeof scope.update === 'function') {
            scope.update({
              visionProvider: provider,
              visionModel: model,
              mode,
              describeStrategy,
              escalation,
              channelOrderMode,
              maskPII,
              maskSystemPaths,
              stripEXIF,
              deskew,
              enhanceImage,
              selfCheckEnabled: selfCheck,
              consensusEnabled: consensus,
              imageMaxWidth,
              imageMaxHeight,
              imageQuality,
              attachMaxItems,
              hideRedundantTools,
              showVisionModeButton,
              showPdfButton,
              showModeButton: showVisionModeButton,
            })
          }
          setSubmittedProvider(provider); setSubmittedModel(model)
          setSubmittedMode(mode); setSubmittedDescribeStrategy(describeStrategy); setSubmittedEscalation(escalation)
          setSubmittedChannelOrderMode(channelOrderMode)
          setSubmittedMaskPII(maskPII); setSubmittedMaskSystemPaths(maskSystemPaths); setSubmittedStripEXIF(stripEXIF)
          setSubmittedDeskew(deskew); setSubmittedEnhanceImage(enhanceImage)
          setSubmittedSelfCheck(selfCheck); setSubmittedConsensus(consensus); setSubmittedImageMaxWidth(imageMaxWidth)
          setSubmittedImageMaxHeight(imageMaxHeight); setSubmittedImageQuality(imageQuality)
          setSubmittedAttachMaxItems(attachMaxItems); setSubmittedHideRedundantTools(hideRedundantTools)
          setSubmittedShowVisionModeButton(showVisionModeButton)
          setSubmittedShowPdfButton(showPdfButton)
          if (typeof window !== 'undefined') {
            window.__DSH_VISION_SHOW_BUTTONS__ = { vision: showVisionModeButton, pdf: showPdfButton }
            if (typeof window.dispatchEvent === 'function') {
              window.dispatchEvent(new CustomEvent('dsh-vision-bridge:config-changed', {
                detail: { showVisionModeButton, showPdfButton, mode }
              }))
            }
          }
          setStatus({ kind: 'ok', msg: t('saved') })
        } catch (e) {
          setStatus({ kind: 'err', msg: String((e && e.message) || e) || t('failed') })
        } finally { setSaving(false) }
      }
      const reset = async () => {
        setSaving(true); setStatus(null)
        try {
          const res = await api('POST', { provider: '', model: '', mode: '', describeStrategy: '', escalation: '' })
          if (!res.ok) throw new Error('HTTP ' + res.status)
          setProvider(''); setModel('')
          setSubmittedProvider(''); setSubmittedModel('')
          setMode('hybrid'); setSubmittedMode('hybrid')
          setDescribeStrategy('auto'); setSubmittedDescribeStrategy('auto')
          setEscalation('simple-only'); setSubmittedEscalation('simple-only')
          setShowVisionModeButton(true); setSubmittedShowVisionModeButton(true)
          setShowPdfButton(true); setSubmittedShowPdfButton(true)
          if (typeof window !== 'undefined') {
            window.__DSH_VISION_SHOW_BUTTONS__ = { vision: true, pdf: true }
            if (typeof window.dispatchEvent === 'function') {
              window.dispatchEvent(new CustomEvent('dsh-vision-bridge:config-changed', {
                detail: { showVisionModeButton: true, showPdfButton: true, mode: 'hybrid' }
              }))
            }
          }
          setStatus({ kind: 'ok', msg: t('reset') })
        } catch (e) {
          setStatus({ kind: 'err', msg: String((e && e.message) || e) || t('failed') })
        } finally { setSaving(false) }
      }

      const detail = submittedProvider && submittedModel
        ? t('current', { provider: submittedProvider, model: submittedModel })
        : t('currentAuto')

      return react_jsx_runtime.jsxs('div', { className: 'vbr', children: [
        react_jsx_runtime.jsx('h2', { children: t('title') }),
        react_jsx_runtime.jsx('p', { className: 'hint', children: t('subtitle') }),
        dirty ? react_jsx_runtime.jsxs('div', {
          className: 'vbr-unsaved-banner',
          children: [
            react_jsx_runtime.jsx('span', { children: '⚠️ ' + t('unsavedBanner') }),
            react_jsx_runtime.jsx('button', {
              className: 'primary',
              disabled: saving,
              onClick: save,
              children: saving ? t('saving') : t('save')
            })
          ]
        }) : null,
        loaded ? react_jsx_runtime.jsxs('div', { children: [
          react_jsx_runtime.jsx('label', { children: t('mode') }),
          react_jsx_runtime.jsxs('select', {
            value: mode,
            onChange: (e) => setMode(e.target.value),
            children: [
              react_jsx_runtime.jsx('option', { value: 'hybrid', children: t('modeHybrid') }),
              react_jsx_runtime.jsx('option', { value: 'llm', children: t('modeLlm') }),
              react_jsx_runtime.jsx('option', { value: 'tools', children: t('modeTools') }),
            ],
          }),
        ] }) : null,
        loaded ? react_jsx_runtime.jsxs('div', { children: [
          react_jsx_runtime.jsx('label', { children: t('describeStrategy') }),
          react_jsx_runtime.jsxs('select', {
            value: describeStrategy,
            onChange: (e) => setDescribeStrategy(e.target.value),
            children: [
              react_jsx_runtime.jsx('option', { value: 'auto', children: t('strategyAuto') }),
              react_jsx_runtime.jsx('option', { value: 'llm', children: t('strategyLlm') }),
              react_jsx_runtime.jsx('option', { value: 'ocr-local', children: t('strategyOcrLocal') }),
              react_jsx_runtime.jsx('option', { value: 'cache-only', children: t('strategyCacheOnly') }),
            ],
          }),
        ] }) : null,
        loaded ? react_jsx_runtime.jsxs('div', { children: [
          react_jsx_runtime.jsx('label', { children: t('escalation') }),
          react_jsx_runtime.jsxs('select', {
            value: escalation,
            onChange: (e) => setEscalation(e.target.value),
            children: [
              react_jsx_runtime.jsx('option', { value: 'simple-only', children: t('escalationSimple') }),
              react_jsx_runtime.jsx('option', { value: 'auto-escalate', children: t('escalationAuto') }),
            ],
          }),
        ] }) : null,
        loaded ? react_jsx_runtime.jsx('h2', { children: t('secRouting') }) : null,
        loaded ? react_jsx_runtime.jsxs('div', { children: [
          react_jsx_runtime.jsx('label', { children: t('channelOrderMode') }),
          react_jsx_runtime.jsxs('select', {
            value: channelOrderMode,
            onChange: (e) => setChannelOrderMode(e.target.value),
            children: [
              react_jsx_runtime.jsx('option', { value: 'manual', children: t('channelOrderManual') }),
              react_jsx_runtime.jsx('option', { value: 'auto-latency', children: t('channelOrderAutoLatency') }),
            ],
          }),
        ] }) : null,
        loaded ? react_jsx_runtime.jsx('h2', { children: t('secImage') }) : null,
        loaded ? react_jsx_runtime.jsxs('div', { children: [
          react_jsx_runtime.jsx('label', { children: t('imageMaxWidth') }),
          react_jsx_runtime.jsx('input', { type: 'number', value: imageMaxWidth, onChange: (e) => setImageMaxWidth(Number(e.target.value)) }),
        ] }) : null,
        loaded ? react_jsx_runtime.jsxs('div', { children: [
          react_jsx_runtime.jsx('label', { children: t('imageMaxHeight') }),
          react_jsx_runtime.jsx('input', { type: 'number', value: imageMaxHeight, onChange: (e) => setImageMaxHeight(Number(e.target.value)) }),
        ] }) : null,
        loaded ? react_jsx_runtime.jsxs('div', { children: [
          react_jsx_runtime.jsx('label', { children: t('imageQuality') }),
          react_jsx_runtime.jsx('input', { type: 'number', min: '1', max: '100', value: imageQuality, onChange: (e) => setImageQuality(Number(e.target.value)) }),
        ] }) : null,
        loaded ? react_jsx_runtime.jsxs('div', { children: [
          react_jsx_runtime.jsx('h2', { children: t('attachments') }),
          react_jsx_runtime.jsx('p', { className: 'hint', children: t('attachmentsHint') }),
          react_jsx_runtime.jsxs('div', { children: [
            react_jsx_runtime.jsx('label', { children: t('attachMaxItems') }),
            react_jsx_runtime.jsx('input', { type: 'number', min: '1', max: '32', value: attachMaxItems, onChange: (e) => setAttachMaxItems(Number(e.target.value)) }),
          ] }),
          react_jsx_runtime.jsxs('div', { className: 'row', children: [
            react_jsx_runtime.jsx('input', { type: 'checkbox', checked: hideRedundantTools, onChange: (e) => setHideRedundantTools(e.target.checked) }),
            react_jsx_runtime.jsx('label', { children: t('hideRedundantTools') }),
          ] }),
        ] }) : null,
        loaded ? react_jsx_runtime.jsxs('div', { children: [
          react_jsx_runtime.jsx('h2', { children: t('composerButtons') }),
          (showVisionModeButton !== submittedShowVisionModeButton || showPdfButton !== submittedShowPdfButton) ? react_jsx_runtime.jsx('p', {
            className: 'hint vbr-unsaved-hint',
            children: '⚠️ ' + t('unsavedComposerHint'),
          }) : null,
          react_jsx_runtime.jsxs('div', { className: 'row', children: [
            react_jsx_runtime.jsx('input', { type: 'checkbox', checked: showVisionModeButton, onChange: (e) => setShowVisionModeButton(e.target.checked) }),
            react_jsx_runtime.jsx('label', { children: t('showVisionModeButton') }),
          ] }),
          react_jsx_runtime.jsxs('div', { className: 'row', children: [
            react_jsx_runtime.jsx('input', { type: 'checkbox', checked: showPdfButton, onChange: (e) => setShowPdfButton(e.target.checked) }),
            react_jsx_runtime.jsx('label', { children: t('showPdfButton') }),
          ] }),
        ] }) : null,
        loaded ? react_jsx_runtime.jsxs('div', { children: [
          react_jsx_runtime.jsx('h2', { children: t('security') }),
          react_jsx_runtime.jsxs('div', { className: 'row', children: [
            react_jsx_runtime.jsx('input', { type: 'checkbox', checked: maskPII, onChange: (e) => setMaskPII(e.target.checked) }),
            react_jsx_runtime.jsx('label', { children: t('maskPII') }),
          ] }),
          react_jsx_runtime.jsxs('div', { className: 'row', children: [
            react_jsx_runtime.jsx('input', { type: 'checkbox', checked: maskSystemPaths, onChange: (e) => setMaskSystemPaths(e.target.checked) }),
            react_jsx_runtime.jsx('label', { children: t('maskSystemPaths') }),
          ] }),
          react_jsx_runtime.jsxs('div', { className: 'row', children: [
            react_jsx_runtime.jsx('input', { type: 'checkbox', checked: stripEXIF, onChange: (e) => setStripEXIF(e.target.checked) }),
            react_jsx_runtime.jsx('label', { children: t('stripEXIF') }),
          ] }),
          react_jsx_runtime.jsxs('div', { className: 'row', children: [
            react_jsx_runtime.jsx('input', { type: 'checkbox', checked: deskew, onChange: (e) => setDeskew(e.target.checked) }),
            react_jsx_runtime.jsx('label', { children: t('deskew') }),
          ] }),
          react_jsx_runtime.jsxs('div', { className: 'row', children: [
            react_jsx_runtime.jsx('input', { type: 'checkbox', checked: enhanceImage, onChange: (e) => setEnhanceImage(e.target.checked) }),
            react_jsx_runtime.jsx('label', { children: t('enhanceImage') }),
          ] }),
          react_jsx_runtime.jsxs('div', { className: 'row', children: [
            react_jsx_runtime.jsx('input', { type: 'checkbox', checked: selfCheck, onChange: (e) => setSelfCheck(e.target.checked) }),
            react_jsx_runtime.jsx('label', { children: t('selfCheck') }),
          ] }),
          react_jsx_runtime.jsxs('div', { className: 'row', children: [
            react_jsx_runtime.jsx('input', { type: 'checkbox', checked: consensus, onChange: (e) => setConsensus(e.target.checked) }),
            react_jsx_runtime.jsx('label', { children: t('consensus') }),
          ] }),
        ] }) : null,
        !loaded
          ? react_jsx_runtime.jsx('p', { className: 'hint', children: t('loading') })
          : null,
        err
          ? react_jsx_runtime.jsx('p', { className: 'err', children: t('failed') + ': ' + err })
          : null,
        loaded && models.length === 0
          ? react_jsx_runtime.jsx('p', { className: 'err', children: t('noVisionModels') })
          : null,
        loaded && models.length > 0 ? react_jsx_runtime.jsxs('div', { children: [
          react_jsx_runtime.jsx('input', { type: 'text', placeholder: t('filterProviders'), value: providerFilter, onChange: (e) => setProviderFilter(e.target.value) }),
          react_jsx_runtime.jsx('label', { children: t('provider') }),
          react_jsx_runtime.jsxs('select', {
            value: provider,
            onChange: (e) => { setProvider(e.target.value); setModel('') },
            children: [
              react_jsx_runtime.jsx('option', { value: '', children: t('auto') }),
              ['cloud', 'local', 'custom'].filter((k) => grouped[k].length > 0).map((k) =>
                react_jsx_runtime.jsxs('optgroup', { label: groupLabels[k], children:
                  grouped[k].map((p) => react_jsx_runtime.jsx('option', { value: p, children: p }, p))
                }, k)
              ),
            ],
          }),
        ] }) : null,
        loaded && provider ? react_jsx_runtime.jsxs('div', { children: [
          react_jsx_runtime.jsx('label', { children: t('model') }),
          react_jsx_runtime.jsxs('select', {
            value: model,
            onChange: (e) => setModel(e.target.value),
            children: modelsForProvider.length > 0 ? [
              react_jsx_runtime.jsx('option', { value: '', children: t('auto') }),
              modelsForProvider.map((m) => react_jsx_runtime.jsx('option', { value: m.model, children: m.vision ? m.model + ' (vision)' : m.model }, m.model)),
            ] : [
              react_jsx_runtime.jsx('option', { value: '', children: '— no vision models for this provider —' }),
            ],
          }),
        ] }) : null,
        react_jsx_runtime.jsx('p', { className: 'hint', children: detail }),
        status ? react_jsx_runtime.jsx('p', { className: status.kind === 'ok' ? 'ok' : 'err', children: status.msg }) : null,
        react_jsx_runtime.jsxs('div', { className: 'row', children: [
          react_jsx_runtime.jsx('button', { className: 'primary', disabled: saving || !dirty, onClick: save, children: saving ? t('saving') : t('save') }),
          (submittedProvider || submittedModel) ? react_jsx_runtime.jsx('button', { disabled: saving, onClick: reset, children: t('reset') }) : null,
        ] }),
        react_jsx_runtime.jsxs('div', { className: 'row', children: [
          react_jsx_runtime.jsx('button', { disabled: benching, onClick: runBench, children: benching ? t('testing') : t('bench') }),
        ] }),
        bench ? react_jsx_runtime.jsx('p', { className: 'hint', children: bench.map((b) => `${b.key}: ${b.okCount}/${b.total} ok, ${b.avgLatencyMs}ms avg, ${b.totalTokensIn || 0}+${b.totalTokensOut || 0} tok`).join(', ') }) : null,
        stats ? react_jsx_runtime.jsx('p', { className: 'hint', children: Object.entries(stats).map(([k, v]) => `${k}: ${v.calls} (${v.avgMs}ms, ${v.errors} err)`).join(', ') }) : null,
        loaded ? react_jsx_runtime.jsxs('div', { children: [
          react_jsx_runtime.jsx('h2', { children: t('channels') }),
          react_jsx_runtime.jsx('p', { className: 'hint', children: t('channelsHint') }),
          channels.length === 0 ? react_jsx_runtime.jsx('p', { className: 'hint', children: t('empty') }) : null,
          channels.map((c, i) => {
            const dot = probe[i]
            // #226-review: badge kind/label computed as plain consts — never
            // pass a ready element into jsx() as its type.
            const st = dot && dot.circuitState
            const badgeKind = st === 'open' ? 'bad'
              : st === 'half-open' ? 'warn'
              : (dot && dot.hasKey ? 'ok' : (dot && dot.key === '' && (c.type === 'ollama' || c.type === 'dsh-catalog') ? 'ok' : 'warn'))
            const badgeLabel = st === 'open' ? t('circuitOpen')
              : st === 'half-open' ? t('circuitHalfOpen')
              : (dot && dot.hasKey ? t('keyOk') : (dot && dot.key === '' && (c.type === 'ollama' || c.type === 'dsh-catalog') ? t('keyOk') : t('keyMissing')))
            const badgeExtra = (dot && dot.avgMs) ? ' · ' + dot.avgMs + 'ms' : ''
            return react_jsx_runtime.jsxs('div', { className: 'vbr-chan', children: [
              react_jsx_runtime.jsxs('div', { className: 'row', children: [
                react_jsx_runtime.jsxs('select', {
                  value: c.type || 'openai-compatible',
                  onChange: (e) => updateChannel(i, {type: e.target.value}),
                  children: [
                    react_jsx_runtime.jsx('option', { value: 'dsh-catalog', children: 'dsh-catalog' }),
                    react_jsx_runtime.jsx('option', { value: 'openai-compatible', children: 'openai-compatible' }),
                    react_jsx_runtime.jsx('option', { value: 'ollama', children: 'ollama' }),
                    react_jsx_runtime.jsx('option', { value: 'custom', children: 'custom' }),
                    react_jsx_runtime.jsx('option', { value: 'vllm', children: 'vllm' }),
                    react_jsx_runtime.jsx('option', { value: 'sglang', children: 'sglang' }),
                  ],
                }),
                react_jsx_runtime.jsx('button', { disabled: saving, onClick: () => removeChannel(i), children: t('remove') }),
              ] }),
              (c.type === 'openai-compatible' || c.type === 'custom' || c.type === 'ollama') ? react_jsx_runtime.jsxs('div', { children: [
                react_jsx_runtime.jsx('label', { children: t('baseURL') }),
                react_jsx_runtime.jsx('input', { type: 'text', value: c.baseURL || '', onChange: (e) => updateChannel(i, {baseURL: e.target.value}) }),
              ] }) : null,
              react_jsx_runtime.jsxs('div', { children: [
                react_jsx_runtime.jsx('label', { children: t('model') }),
                react_jsx_runtime.jsx('input', { type: 'text', value: c.model || '', onChange: (e) => updateChannel(i, {model: e.target.value}) }),
              ] }),
              (c.type === 'vllm' || c.type === 'sglang') ? react_jsx_runtime.jsxs('div', { children: [
                react_jsx_runtime.jsx('label', { children: 'top_p' }),
                react_jsx_runtime.jsx('input', { type: 'number', step: '0.1', value: c.params?.top_p || '', onChange: (e) => updateChannel(i, {params: {...(c.params || {}), top_p: Number(e.target.value)}}) }),
              ] }) : null,
              (c.type === 'vllm' || c.type === 'sglang') ? react_jsx_runtime.jsxs('div', { children: [
                react_jsx_runtime.jsx('label', { children: 'temperature' }),
                react_jsx_runtime.jsx('input', { type: 'number', step: '0.1', value: c.params?.temperature || '', onChange: (e) => updateChannel(i, {params: {...(c.params || {}), temperature: Number(e.target.value)}}) }),
              ] }) : null,
              c.type === 'dsh-catalog' ? react_jsx_runtime.jsxs('div', { children: [
                react_jsx_runtime.jsx('label', { children: t('provider') }),
                react_jsx_runtime.jsx('input', { type: 'text', value: c.provider || '', onChange: (e) => updateChannel(i, {provider: e.target.value}) }),
              ] }) : null,
              c.type !== 'dsh-catalog' && c.type !== 'ollama' ? react_jsx_runtime.jsxs('div', { children: [
                react_jsx_runtime.jsx('label', { children: t('apiKey') }),
                react_jsx_runtime.jsx('input', { type: 'text', value: c.apiKey || '', onChange: (e) => updateChannel(i, {apiKey: e.target.value}) }),
              ] }) : null,
              c.type === 'webhook' ? react_jsx_runtime.jsxs('div', { children: [
                react_jsx_runtime.jsx('label', { children: t('protocol') }),
                react_jsx_runtime.jsxs('select', {
                  value: c.protocol || 'rest',
                  onChange: (e) => updateChannel(i, {protocol: e.target.value}),
                  children: [
                    react_jsx_runtime.jsx('option', { value: 'rest', children: 'REST' }),
                    react_jsx_runtime.jsx('option', { value: 'jsonrpc', children: 'JSON-RPC' }),
                  ],
                }),
              ] }) : null,
              c.type === 'webhook' && c.protocol === 'jsonrpc' ? react_jsx_runtime.jsxs('div', { children: [
                react_jsx_runtime.jsx('label', { children: t('method') }),
                react_jsx_runtime.jsx('input', { type: 'text', value: c.method || 'describe', onChange: (e) => updateChannel(i, {method: e.target.value}) }),
              ] }) : null,
              c.type === 'custom' ? react_jsx_runtime.jsxs('div', { children: [
                react_jsx_runtime.jsx('label', { children: t('requestTemplate') }),
                react_jsx_runtime.jsx('input', { type: 'text', value: c.requestTemplate || '', onChange: (e) => updateChannel(i, {requestTemplate: e.target.value}) }),
              ] }) : null,
              c.type === 'custom' ? react_jsx_runtime.jsxs('div', { children: [
                react_jsx_runtime.jsx('label', { children: t('responsePath') }),
                react_jsx_runtime.jsx('input', { type: 'text', value: c.responsePath || '', onChange: (e) => updateChannel(i, {responsePath: e.target.value}) }),
              ] }) : null,
              badge(badgeKind, badgeLabel + badgeExtra),
            ] }, i)
          }),
          react_jsx_runtime.jsxs('div', { className: 'row', children: [
            react_jsx_runtime.jsxs('select', {
              id: 'vbr-add-type',
              defaultValue: 'openai-compatible',
              children: [
                react_jsx_runtime.jsx('option', { value: 'dsh-catalog', children: 'dsh-catalog' }),
                react_jsx_runtime.jsx('option', { value: 'openai-compatible', children: 'openai-compatible' }),
                react_jsx_runtime.jsx('option', { value: 'ollama', children: 'ollama' }),
                react_jsx_runtime.jsx('option', { value: 'custom', children: 'custom' }),
                react_jsx_runtime.jsx('option', { value: 'vllm', children: 'vllm' }),
                react_jsx_runtime.jsx('option', { value: 'sglang', children: 'sglang' }),
              ],
            }),
            react_jsx_runtime.jsx('button', {
              onClick: () => {
                const sel = document.getElementById('vbr-add-type')
                addChannel(sel ? sel.value : 'openai-compatible')
              },
              children: t('addChannel'),
            }),
            react_jsx_runtime.jsx('button', { className: 'primary', disabled: saving, onClick: saveChannels, children: t('save') }),
          ] }),
          react_jsx_runtime.jsxs('div', { className: 'row', children: [
            react_jsx_runtime.jsx('button', { disabled: testing, onClick: runTest, children: testing ? t('testing') : t('testVision') }),
            testResult ? react_jsx_runtime.jsx('p', { className: testResult.ok ? 'ok' : 'err', children: testResult.msg }) : null,
          ] }),
          react_jsx_runtime.jsx(UpdaterBlock, { t }),
        ] }) : null,
        react_jsx_runtime.jsx('div', {
          className: 'row',
          style: { justifyContent: 'flex-end', marginTop: '8px', paddingTop: '12px', borderTop: '1px solid var(--dsw-alias-border-l2)' },
          children: react_jsx_runtime.jsx('a', {
            href: 'https://github.com/GooDAnDReaDY/dsh-vision-bridge',
            target: '_blank',
            rel: 'noopener noreferrer',
            style: {
              display: 'inline-flex', alignItems: 'center', gap: '4px',
              height: '32px', padding: '0 12px', borderRadius: '8px',
              border: '1px solid var(--dsw-alias-border-l2)',
              background: 'var(--dsw-alias-bg-layer-2)',
              color: 'var(--dsw-alias-label-primary)',
              fontSize: '12px', textDecoration: 'none', boxSizing: 'border-box',
            },
            children: t('starCta'),
          }),
        }),
      ] })
    }

      // #111: single-fire guard — the entry point can be invoked twice (e.g.
      // when a service is checked before it exists); without a flag we'd mount
      // two independent states that drift apart.
      let applied = false
      function apply(ctx) {
        if (applied) return
        applied = true

        if (typeof ctx.effect === 'function') {
          ctx.effect(() => {
            return () => {
              applied = false
            }
          }, 'dsh-vision-bridge: lifecycle state')
        }

        // #90: Global Lightbox Viewer for Chat Images (Idempotent & Cleaned Up on Dispose)
        if (typeof window !== 'undefined' && typeof document !== 'undefined') {
          const openLightbox = (imgSrc, altText) => {
            let existing = document.getElementById('vbr-lightbox-overlay');
            if (existing) existing.remove();

            const overlay = document.createElement('div');
            overlay.id = 'vbr-lightbox-overlay';
            overlay.style.cssText = 'position:fixed;inset:0;z-index:999999;background:var(--dsw-alias-bg-mask, var(--dsw-alias-bg-layer-1));backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;cursor:zoom-out;padding:24px;animation:vbrFadeIn 0.2s ease-out;';

            const img = document.createElement('img');
            img.src = imgSrc;
            img.alt = altText || 'Preview';
            img.style.cssText = 'max-width:92vw;max-height:90vh;border-radius:8px;box-shadow:var(--dsw-alias-shadow-l3, 0 12px 48px var(--dsw-alias-border-l2));object-fit:contain;cursor:default;';

            const onKey = (e) => {
              if (e.key === 'Escape') {
                closeLightbox();
              }
            };

            const closeLightbox = () => {
              window.removeEventListener('keydown', onKey);
              overlay.remove();
            };

            const closeBtn = document.createElement('button');
            closeBtn.textContent = '✕';
            closeBtn.style.cssText = 'position:absolute;top:20px;right:24px;background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);border:none;width:36px;height:36px;border-radius:50%;font-size:18px;cursor:pointer;display:flex;align-items:center;justify-content:center;';
            closeBtn.onclick = closeLightbox;

            overlay.onclick = (e) => {
              if (e.target === overlay || e.target === closeBtn) closeLightbox();
            };

            window.addEventListener('keydown', onKey);

            overlay.appendChild(img);
            overlay.appendChild(closeBtn);
            document.body.appendChild(overlay);
          };

          const onDocClick = (e) => {
            const img = e.target.closest('img');
            if (!img) return;
            if (img.width < 40 && img.height < 40) return;
            if (img.closest('#vbr-lightbox-overlay') || img.closest('.vbr-card-chevron') || img.closest('button')) return;
            if (img.src && (img.src.startsWith('data:image') || img.src.includes('attachment') || img.src.includes('blob:') || img.src.includes('http'))) {
              e.preventDefault();
              e.stopPropagation();
              openLightbox(img.src, img.alt);
            }
          };

          if (typeof ctx.effect === 'function') {
            ctx.effect(() => {
              if (!window.__vbr_lightbox_installed) {
                window.__vbr_lightbox_installed = true;
                document.addEventListener('click', onDocClick, true);
              }
              return () => {
                document.removeEventListener('click', onDocClick, true);
                window.__vbr_lightbox_installed = false;
                const existing = document.getElementById('vbr-lightbox-overlay');
                if (existing) existing.remove();
              };
            }, 'dsh-vision-bridge: lightbox click listener');
          } else {
            if (!window.__vbr_lightbox_installed) {
              window.__vbr_lightbox_installed = true;
              document.addEventListener('click', onDocClick, true);
            }
          }
        }

        // Register the plugin's own dictionaries so the DSH locale service can
        // bind its namespace and the UI follows the active UI language live.
        // #222 / #400: Safe registration with try/catch and disposer cleanup.
        try {
          if (typeof ctx.effect === 'function') {
            ctx.effect(() => {
              let dispose = null
              try {
                const localeService = ctx.get ? ctx.get('locale') : ctx.locale
                if (localeService && typeof localeService.register === 'function') {
                  dispose = localeService.register(NS, { en, zh })
                } else if (ctx.locale && typeof ctx.locale.register === 'function') {
                  dispose = ctx.locale.register(NS, { en, zh })
                }
              } catch (taken) {
                console.warn('[dsh-vision-bridge] dictionary already registered:', taken && taken.message)
              }
              return () => {
                if (typeof dispose === 'function') {
                  try {
                    dispose()
                  } catch (err) { if (typeof console !== 'undefined' && console.debug) console.debug(err);
                    /* bestEffort locale dispose */
                  }
                }
              }
            }, 'dsh-vision-bridge: dictionaries')
          } else {
            try {
              const localeService = ctx.get ? ctx.get('locale') : ctx.locale
              if (localeService && typeof localeService.register === 'function') {
                localeService.register(NS, { en, zh })
              } else if (ctx.locale && typeof ctx.locale.register === 'function') {
                ctx.locale.register(NS, { en, zh })
              }
            } catch (taken) {
              console.warn('[dsh-vision-bridge] dictionary already registered:', taken && taken.message)
            }
          }
        } catch (err) {
          console.warn('[dsh-vision-bridge] dictionary registration error:', err && err.message)
        }
        function useLocale() {
          return useActiveLocale(ctx)
        }
        // #44 / #222, #435: collapsible card in Plugins tab (like Model Sync/Spendmeter).
        // key must equal settings namespace (NS). Redundant top-level settings.section removed.
        function VisionCard(props) {
          const page = !!(props && props.view === 'page')
          const activeLocale = useLocale()
          const locale = (props && props.locale) || activeLocale
          const t = react.useMemo(() => makeT(locale, en, locale, props && props.t), [locale, props && props.t])
          const [open, setOpen] = react.useState(!!page)
          // #226: card-level channel health badge from /channels probe.
          const [chan, setChan] = react.useState(null)
          react.useEffect(() => {
            let alive = true
            fetch('/dsh-vision-bridge/channels', { cache: 'no-store' })
              .then((r) => r.json())
              .then((d) => {
                if (!alive || !d || !Array.isArray(d.probe)) return
                const total = d.probe.length
                // #226-review: aggregate mirrors the per-row logic — a keyless-type
          // channel (ollama/dsh-catalog) without a stored failure state is ok.
          const ok = d.probe.filter((p) => p.circuitState !== 'open' && (p.hasKey || (p.key === '' && (p.type === 'ollama' || p.type === 'dsh-catalog')))).length
                setChan({ total, ok })
              })
              .catch((err) => { if (typeof console !== "undefined" && console.debug) console.debug("[dsh-vision-bridge] ignored rejection", err) })
            return () => { alive = false }
          }, [])
          const [cardDirty, setCardDirty] = react.useState(false)
          const kind = !chan ? '' : chan.total === 0 ? 'neutral' : (chan.ok === chan.total ? 'ok' : (chan.ok > 0 ? 'warn' : 'bad'))
          const badgeText = !chan ? '' : (chan.total === 0 ? t('auto') : 'ch ' + chan.ok + '/' + chan.total)
          // Row seat (plugins.row.config): the host page draws title/icon/crumb and the
          // padding, so the summary is a one-liner and the page drops our card chrome.
          if (props && props.view === 'summary') {
            return react.createElement('span', { className: 'vbr-card-description' }, t('subtitle'))
          }
          if (page) {
            return react.createElement('div', { className: 'vbr-page' },
              react.createElement(VisionSection, { ...props, locale, t, onDirtyChange: setCardDirty }),
            )
          }
          return react.createElement('div', { className: 'vbr-card' + (open ? ' vbr-card-open' : '') },
            react.createElement('button', { type: 'button', className: 'vbr-card-header', 'aria-expanded': open, onClick: () => setOpen((v) => !v) },
              react.createElement('span', { className: 'vbr-card-head-text' },
                react.createElement('span', { className: 'vbr-card-name' }, t('title')),
                react.createElement('span', { className: 'vbr-card-description' }, t('subtitle'))),
              cardDirty ? badge('warn', t('unsaved')) : (badgeText ? badge(kind, badgeText) : null),
              react.createElement('span', { className: 'vbr-card-chevron', 'aria-hidden': 'true' }, react.createElement(Chevron))),
            open ? react.createElement('div', { className: 'vbr-body' }, react.createElement(VisionSection, { ...props, locale, t, onDirtyChange: setCardDirty })) : null)
        }
        const Boundary = createErrorBoundary('VisionSettings')
        // #335, #435: plugins.row.config registered FIRST (current DSH core row seat),
        // with plugins.item as Plugins list seat. Retired settings.plugin.item removed (#435).
        registerSlotWhenReady(ctx, 'plugins.row.config', (slots) =>
          slots.inject('plugins.row.config', () =>
            slots.register(
              {
                name: 'plugins.row.config',
                key: ROW_CONFIG_KEY,
                locale: NS,
                inject: () => ({ ctx }),
              },
              (props) => react.createElement(Boundary, null, react.createElement(VisionCard, props)),
            ),
          ),
        )
        registerSlotWhenReady(ctx, 'plugins.item', (slots) =>
          slots.inject('plugins.item', () =>
            slots.register(
              {
                name: 'plugins.item',
                id: ROW_ID,
                order: 60,
                label: () => 'Vision Bridge',
                locale: NS,
                inject: () => ({ ctx }),
              },
              (props) => react.createElement(Boundary, null, react.createElement(VisionCard, props)),
            ),
          ),
        )
      // ------------------------------------------------------- conversation.input.right / composer bar
      // Renders the mode toggle ("👁️ Vision: hybrid") and the "📄 +PDF" button right next to the message input.
      let activeInputActions = null
      let activeT = null

      const getActiveT = () => {
        if (typeof activeT === 'function') return activeT
        let lang = ''
        if (ctx && ctx.locale && typeof ctx.locale.getSnapshot === 'function') {
          try {
            const snap = ctx.locale.getSnapshot()
            if (snap && typeof snap.active === 'string') lang = snap.active
          } catch (err) { if (typeof console !== 'undefined' && console.debug) console.debug(err);
            /* bestEffort locale snapshot */
          }
        }
        if (!lang && typeof navigator !== 'undefined') {
          lang = String(navigator.language || '').slice(0, 2)
        }
        return makeT(lang, en, lang)
      }

      const handlePdfUpload = async (file, inputActionsOverride) => {
        const t = getActiveT()
        const showToast = (msg, isErr) => {
          let toastEl = document.getElementById('vbr-pdf-toast')
          if (!toastEl) {
            toastEl = document.createElement('div')
            toastEl.id = 'vbr-pdf-toast'
            toastEl.className = 'vbr-toast'
            document.body.appendChild(toastEl)
          }
          // #226: state-token colors instead of hardcoded hex.
          toastEl.className = 'vbr-toast ' + (isErr ? 'vbr-toast-err' : 'vbr-toast-ok')
          toastEl.textContent = msg
          setTimeout(() => { if (toastEl) toastEl.remove() }, 4000)
        }

        showToast(t('pdf_converting'), false)
        try {
          const res = await fetch('/dsh-vision-bridge/upload-pdf', {
            method: 'POST',
            headers: { 'Content-Type': 'application/pdf' },
            body: file,
          })
          const d = await res.json()
          if (!res.ok || !d.ok) throw new Error(d.error || 'PDF conversion failed')
          showToast(t('pdf_loaded', { count: d.count }), false)

          if (d.pages && d.pages.length > 0) {
            const actions = inputActionsOverride || activeInputActions || (typeof window !== 'undefined' && window.__dsh_input_actions)
            const attachmentIds = []
            for (const p of d.pages) {
              if (p.dataUrl) {
                const b64Data = p.dataUrl.split(',')[1]
                const byteChars = atob(b64Data)
                const byteNumbers = new Array(byteChars.length)
                for (let i = 0; i < byteChars.length; i++) byteNumbers[i] = byteChars.charCodeAt(i)
                const byteArray = new Uint8Array(byteNumbers)
                const imgBlob = new Blob([byteArray], { type: 'image/png' })
                const imgFile = new File([imgBlob], p.name, { type: 'image/png' })

                const dt = new DataTransfer()
                dt.items.add(imgFile)
                const activeEl = document.querySelector('textarea, [contenteditable="true"]') || document.body
                const pasteEv = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt })
                activeEl.dispatchEvent(pasteEv)
              } else if (p.attachmentId) {
                attachmentIds.push(p.attachmentId)
              }
            }

            if (attachmentIds.length > 0) {
              if (actions) {
                if (typeof actions.addAttachments === 'function') {
                  try {
                    actions.addAttachments(attachmentIds)
                  } catch (err) { if (typeof console !== 'undefined' && console.debug) console.debug(err);
                    /* bestEffort inputActions addAttachments */
                  }
                } else if (typeof actions.addAttachment === 'function') {
                  try {
                    for (const id of attachmentIds) actions.addAttachment(id)
                  } catch (err) { if (typeof console !== 'undefined' && console.debug) console.debug(err);
                    /* bestEffort inputActions addAttachment */
                  }
                } else if (typeof actions.insertAttachments === 'function') {
                  try {
                    actions.insertAttachments(attachmentIds)
                  } catch (err) { if (typeof console !== 'undefined' && console.debug) console.debug(err);
                    /* bestEffort inputActions insertAttachments */
                  }
                }
              }

              if (typeof window !== 'undefined') {
                window.__vbr_composer_attachments = (window.__vbr_composer_attachments || []).concat(attachmentIds)
                const composerEl = document.querySelector('textarea, [contenteditable="true"], .composer, .input-bar') || document
                try {
                  const ev = new CustomEvent('dsh:add-attachments', {
                    bubbles: true,
                    detail: { attachmentIds, pages: d.pages },
                  })
                  composerEl.dispatchEvent(ev)
                } catch (err) { if (typeof console !== 'undefined' && console.debug) console.debug(err);
                  /* bestEffort dispatch custom event */
                }
              }
            }
          }
        } catch (e) {
          showToast(t('pdf_error', { error: e.message || e }), true)
        }
      }

      if (typeof window !== 'undefined') {
        window.__vbr_handle_pdf_upload = handlePdfUpload
      }

      // Global Drag & Drop Handler for PDFs (Cleaned Up on Dispose)
      if (typeof window !== 'undefined') {
        const onDragOver = (e) => {
          if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
            e.preventDefault()
          }
        }

        const onDrop = async (e) => {
          const files = e.dataTransfer ? Array.from(e.dataTransfer.files || []) : []
          const pdfFile = files.find((f) => f.name && f.name.toLowerCase().endsWith('.pdf'))
          if (pdfFile) {
            e.preventDefault()
            e.stopPropagation()
            await handlePdfUpload(pdfFile)
          }
        }

        if (typeof ctx.effect === 'function') {
          ctx.effect(() => {
            if (!window.__vbr_pdf_drag_installed) {
              window.__vbr_pdf_drag_installed = true
              window.addEventListener('dragover', onDragOver, false)
              window.addEventListener('drop', onDrop, true)
            }
            return () => {
              window.removeEventListener('dragover', onDragOver, false)
              window.removeEventListener('drop', onDrop, true)
              window.__vbr_pdf_drag_installed = false
              if (typeof window !== 'undefined' && window.__vbr_handle_pdf_upload === handlePdfUpload) {
                window.__vbr_handle_pdf_upload = null
              }
            }
          }, 'dsh-vision-bridge: pdf drag drop')
        } else {
          if (!window.__vbr_pdf_drag_installed) {
            window.__vbr_pdf_drag_installed = true
            window.addEventListener('dragover', onDragOver, false)
            window.addEventListener('drop', onDrop, true)
          }
        }
      }

      function VisionInputControls(props) {
        const activeLocale = useLocale()
        const locale = (props && props.locale) || activeLocale
        const t = react.useMemo(() => makeT(locale, en, locale, props && props.t), [locale, props && props.t])
        activeT = t
        activeInputActions = (props && (props.inputActions || props.actions || props.composer)) || activeInputActions
        const getInitVisionButton = () => {
          if (typeof window !== 'undefined' && window.__DSH_VISION_SHOW_BUTTONS__ && typeof window.__DSH_VISION_SHOW_BUTTONS__.vision === 'boolean') {
            return window.__DSH_VISION_SHOW_BUTTONS__.vision
          }
          try {
            const scope = (props?.ctx || ctx)?.configForms && typeof (props?.ctx || ctx).configForms.get === 'function'
              ? (props?.ctx || ctx).configForms.get(NS)
              : null
            const snap = scope && typeof scope.getSnapshot === 'function' ? scope.getSnapshot() : null
            const val = snap?.value || snap
            if (val) {
              if (typeof val.showVisionModeButton === 'boolean') return val.showVisionModeButton
              if (typeof val.showModeButton === 'boolean') return val.showModeButton
            }
          } catch (_e) { void _e }
          return true
        }
        const getInitPdfButton = () => {
          if (typeof window !== 'undefined' && window.__DSH_VISION_SHOW_BUTTONS__ && typeof window.__DSH_VISION_SHOW_BUTTONS__.pdf === 'boolean') {
            return window.__DSH_VISION_SHOW_BUTTONS__.pdf
          }
          try {
            const scope = (props?.ctx || ctx)?.configForms && typeof (props?.ctx || ctx).configForms.get === 'function'
              ? (props?.ctx || ctx).configForms.get(NS)
              : null
            const snap = scope && typeof scope.getSnapshot === 'function' ? scope.getSnapshot() : null
            const val = snap?.value || snap
            if (val && typeof val.showPdfButton === 'boolean') return val.showPdfButton
          } catch (_e) { void _e }
          return true
        }
        const [currentMode, setCurrentMode] = react.useState('hybrid')
        const [showVisionModeButton, setShowVisionModeButton] = react.useState(getInitVisionButton)
        const [showPdfButton, setShowPdfButton] = react.useState(getInitPdfButton)
        const MODES = ['hybrid', 'llm', 'tools']

        const applyConfig = (d) => {
          if (!d || typeof d !== 'object') return
          if (typeof d.mode === 'string' && MODES.includes(d.mode)) {
            setCurrentMode(d.mode)
          }
          let vBtn = null
          if (typeof d.showVisionModeButton === 'boolean') {
            vBtn = d.showVisionModeButton
          } else if (typeof d.showModeButton === 'boolean') {
            vBtn = d.showModeButton
          }
          if (vBtn !== null) setShowVisionModeButton(vBtn)
          let pBtn = null
          if (typeof d.showPdfButton === 'boolean') {
            pBtn = d.showPdfButton
            setShowPdfButton(pBtn)
          }
          if (typeof window !== 'undefined') {
            window.__DSH_VISION_SHOW_BUTTONS__ = {
              vision: vBtn !== null ? vBtn : (typeof window.__DSH_VISION_SHOW_BUTTONS__?.vision === 'boolean' ? window.__DSH_VISION_SHOW_BUTTONS__.vision : true),
              pdf: pBtn !== null ? pBtn : (typeof window.__DSH_VISION_SHOW_BUTTONS__?.pdf === 'boolean' ? window.__DSH_VISION_SHOW_BUTTONS__.pdf : true)
            }
          }
        }

        const refresh = async () => {
          try {
            const r = await fetch('/dsh-vision-bridge/config', { cache: 'no-store' })
            const d = await r.json().catch(() => ({}))
            applyConfig(d)
          } catch (err) { if (typeof console !== 'undefined' && console.debug) console.debug('[dsh-vision-bridge:client] mode fetch error:', err?.message || err) }
        }

        react.useEffect(() => {
          refresh()
          const onFocus = () => refresh()
          window.addEventListener('focus', onFocus)
          const onConfigEvent = (e) => {
            const detail = e?.detail
            if (detail) applyConfig(detail)
            else refresh()
          }
          window.addEventListener('dsh-vision-bridge:config-changed', onConfigEvent)
          return () => {
            window.removeEventListener('focus', onFocus)
            window.removeEventListener('dsh-vision-bridge:config-changed', onConfigEvent)
          }
        }, [])

        react.useEffect(() => {
          let off = null
          try {
            const scope = (props?.ctx || ctx)?.configForms && typeof (props?.ctx || ctx).configForms.get === 'function'
              ? (props?.ctx || ctx).configForms.get(NS)
              : null
            if (scope && typeof scope.subscribe === 'function') {
              off = scope.subscribe(() => {
                try {
                  const s = scope.getSnapshot ? scope.getSnapshot() : null
                  const val = s?.value || s || {}
                  applyConfig(val)
                } catch (err) {
                  if (typeof console !== 'undefined' && console.debug) console.debug('[dsh-vision-bridge:client] scope update error:', err?.message || err)
                }
              })
            }
          } catch (err) {
            if (typeof console !== 'undefined' && console.debug) console.debug('[dsh-vision-bridge:client] scope subscribe error:', err?.message || err)
          }
          return () => { if (typeof off === 'function') off() }
        }, [props?.ctx])

        const toggleMode = async (e) => {
          e?.preventDefault()
          e?.stopPropagation()
          const next = MODES[(MODES.indexOf(currentMode) + 1) % MODES.length]
          setCurrentMode(next)
          try {
            await fetch('/dsh-vision-bridge/config', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ mode: next }),
            })
          } catch (err) { if (typeof console !== 'undefined' && console.debug) console.debug('[dsh-vision-bridge:client] mode post error:', err?.message || err) }
        }

        const onPdfClick = (e) => {
          e?.preventDefault()
          e?.stopPropagation()
          let fileInput = document.getElementById('vbr-pdf-file-input')
          const handleSelection = async (ev) => {
            const file = ev.target.files?.[0]
            if (!file) return
            await handlePdfUpload(file, props && (props.inputActions || props.actions || props.composer))
            fileInput.value = ''
          }
          if (!fileInput) {
            fileInput = document.createElement('input')
            fileInput.id = 'vbr-pdf-file-input'
            fileInput.type = 'file'
            fileInput.accept = '.pdf,application/pdf'
            fileInput.style.display = 'none'
            fileInput.onchange = handleSelection
            document.body.appendChild(fileInput)
          } else {
            fileInput.onchange = handleSelection
          }
          fileInput.click()
        }

        const modeTitle = currentMode === 'hybrid'
          ? t('mode_hybrid_title')
          : (currentMode === 'llm' ? t('mode_llm_title') : t('mode_tools_title'))

        if (!showVisionModeButton && !showPdfButton) {
          return null
        }

        return react.createElement('div', {
          style: { display: 'inline-flex', alignItems: 'center', gap: '6px', margin: '0 4px' },
        },
          showVisionModeButton ? react.createElement('button', {
            type: 'button',
            className: 'vbr-input-btn' + (currentMode === 'hybrid' ? ' active' : ''),
            title: modeTitle + t('mode_click_to_switch'),
            onClick: toggleMode,
          }, '👁️ ' + t('title') + ': ' + currentMode) : null,
          showPdfButton ? react.createElement('button', {
            type: 'button',
            className: 'vbr-input-btn',
            title: t('pdf_upload_title'),
            onClick: onPdfClick,
          }, t('pdf_button')) : null
        )
      }

      // Slot 1: conversation.input.right (alongside subscriptions and voice)
      const InputBoundary = createErrorBoundary('VisionComposer')
      registerSlotWhenReady(ctx, 'conversation.input.right', (slots) =>
        slots.inject('conversation.input.right', () =>
          slots.register(
            {
              name: 'conversation.input.right',
              id: '@goodandready/dsh-vision-bridge-mode',
              order: 7,
              locale: NS,
              label: () => 'Vision Mode',
            },
            (props) => react.createElement(InputBoundary, null, react.createElement(VisionInputControls, { ...props })),
          ),
        ),
      )
    }
    exports.apply = apply
    exports.inject = ['slots', 'locale', 'configForms']
    return module.exports
  },
})
