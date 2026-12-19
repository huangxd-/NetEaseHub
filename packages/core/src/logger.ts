export interface CoreLogger {
  info: (...args: unknown[]) => void
  warn: (...args: unknown[]) => void
}

export const logger: CoreLogger = {
  info: (...args) => console.info('[NetEaseHub]', ...args),
  warn: (...args) => console.warn('[NetEaseHub]', ...args)
}
