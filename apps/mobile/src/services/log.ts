import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'

type LogLevel = 'info' | 'warn' | 'error'

const MAX_ENTRIES = 400
const entries: Array<{ at: number; level: LogLevel; message: string }> = []

function scrub(message: string): string {
  return message
    .replace(/(cookie|authorization|x-nos-token|token|secret)=([^&\s;]+)/gi, '$1=[已隐藏]')
    .replace(/https?:\/\/[^\s]*[?&](token|key|secret|code|sign)=[^\s&]+/gi, '[已脱敏接口地址]')
}

export function logEvent(level: LogLevel, message: string): void {
  entries.push({ at: Date.now(), level, message: scrub(message) })
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES)
}

export function logInfo(message: string): void {
  logEvent('info', message)
}

export function logError(error: unknown, context?: string): void {
  const message = error instanceof Error ? error.message : String(error)
  logEvent('error', context ? `${context}: ${message}` : message)
}

export function exportLogText(extra?: string): string {
  const lines = [
    'NetEaseHub Mobile Diagnostics',
    `generatedAt=${new Date().toISOString()}`,
    '',
    ...entries.map(
      entry =>
        `${new Date(entry.at).toISOString()} [${entry.level.toUpperCase()}] ${entry.message}`
    )
  ]
  if (extra) lines.push('', '--- diagnostics ---', extra)
  return lines.join('\n')
}

export async function shareLogs(extra?: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('当前设备不支持系统分享')
  }
  const path = `${FileSystem.cacheDirectory}neteasehub-diagnostics-${Date.now()}.txt`
  await FileSystem.writeAsStringAsync(path, exportLogText(extra), {
    encoding: FileSystem.EncodingType.UTF8
  })
  await Sharing.shareAsync(path, {
    mimeType: 'text/plain',
    dialogTitle: '导出 NetEaseHub 诊断日志'
  })
}
