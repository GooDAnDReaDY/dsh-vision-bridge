let activeLogger = null

const sink = typeof console !== 'undefined' ? console : null

const fallbackLogger = {
  debug: (...args) => { if (sink && typeof sink.debug === 'function') sink.debug(...args) },
  info: (...args) => { if (sink && typeof sink.info === 'function') sink.info(...args) },
  warn: (...args) => { if (sink && typeof sink.warn === 'function') sink.warn(...args) },
  error: (...args) => { if (sink && typeof sink.error === 'function') sink.error(...args) },
}

export function getLogger(ctx, scope = 'vision-bridge') {
  if (ctx && typeof ctx.logger === 'function') {
    try {
      return ctx.logger(scope)
    } catch (_err) { if (_err) { /* best-effort */ }
      // logger factory failed; safe fallback
    }
  }
  if (ctx && ctx.logger && typeof ctx.logger.info === 'function') {
    return ctx.logger
  }
  return fallbackLogger
}

export function setPluginLogger(logger) {
  activeLogger = logger
}

export function getPluginLogger(ctx) {
  if (ctx) {
    const l = getLogger(ctx)
    if (l) return l
  }
  if (activeLogger) return activeLogger
  return fallbackLogger
}
