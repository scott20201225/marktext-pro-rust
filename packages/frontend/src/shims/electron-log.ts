const logger = {
  info: (...args: unknown[]) => console.info('[marktext]', ...args),
  warn: (...args: unknown[]) => console.warn('[marktext]', ...args),
  error: (...args: unknown[]) => console.error('[marktext]', ...args),
  debug: (...args: unknown[]) => console.debug('[marktext]', ...args),
  transports: {
    console: {
      level: 'info' as string | boolean
    }
  }
}

export default logger
