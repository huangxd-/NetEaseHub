import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export type CommitCategory = 'feature' | 'fix' | 'other'

export interface ReleaseNoteGroups {
  features: string[]
  fixes: string[]
  others: string[]
}

export interface BuildReleaseNotesOptions {
  version: string
  tag: string
  repo: string
  commits: string[]
  previousTag?: string | null
  manualNotes?: string | null
}

interface ParsedCommit {
  type: string
  scope?: string
  description: string
}

const CONVENTIONAL = /^([a-zA-Z]+)(?:\(([^)]+)\))?!?:\s*(.+)$/

const INSTALL_NOTES = `## 下载与安装说明

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| macOS | \`NetEaseHub-<版本>.dmg\` / \`NetEaseHub-<版本>-arm64.dmg\` | 未签名，首次打开若被拦截，请右键「打开」或在「系统设置 → 隐私与安全性」中允许 |
| Windows | \`NetEaseHub-Setup-<版本>.exe\` | 未签名，SmartScreen 提示时选择「更多信息 → 仍要运行」 |
| iOS | \`NetEaseHub-<版本>-ios-unsigned.ipa\` | 未签名，需使用 AltStore、Sideloadly 等工具自签安装 |
| Android | \`NetEaseHub-<版本>-android.apk\` | 可直接侧载安装，安装前需允许「安装未知来源应用」 |`

export function repoRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..')
}

export function parseCommitSubject(subject: string): ParsedCommit | null {
  const match = CONVENTIONAL.exec(subject.trim())
  if (!match) return null
  return {
    type: match[1].toLowerCase(),
    scope: match[2]?.trim() || undefined,
    description: match[3].trim()
  }
}

export function classifyCommit(subject: string): CommitCategory {
  const parsed = parseCommitSubject(subject)
  if (!parsed) return 'other'
  if (parsed.type === 'feat') return 'feature'
  if (parsed.type === 'fix' || parsed.type === 'perf') return 'fix'
  return 'other'
}

export function formatCommit(subject: string): string {
  const parsed = parseCommitSubject(subject)
  if (!parsed) return subject.trim()
  return parsed.scope ? `[${parsed.scope}] ${parsed.description}` : parsed.description
}

export function categorizeCommits(subjects: string[]): ReleaseNoteGroups {
  const groups: ReleaseNoteGroups = { features: [], fixes: [], others: [] }

  for (const subject of subjects) {
    const trimmed = subject.trim()
    if (!trimmed || /^Merge\b/i.test(trimmed)) continue

    const category = classifyCommit(trimmed)
    const text = formatCommit(trimmed)
    if (category === 'feature') {
      groups.features.push(text)
    } else if (category === 'fix') {
      groups.fixes.push(text)
    } else {
      groups.others.push(text)
    }
  }

  return groups
}

function appendGroup(lines: string[], title: string, items: string[]): void {
  if (items.length === 0) return
  lines.push(`### ${title}`)
  for (const item of items) {
    lines.push(`- ${item}`)
  }
  lines.push('')
}

export function buildReleaseNotes(options: BuildReleaseNotesOptions): string {
  if (options.manualNotes && options.manualNotes.trim()) {
    return `${options.manualNotes.trim()}\n`
  }

  const groups = categorizeCommits(options.commits)
  const lines: string[] = []

  lines.push(`## NetEaseHub ${options.tag}`)
  lines.push('')

  if (!options.previousTag) {
    lines.push('首个正式版本。')
    lines.push('')
  }

  appendGroup(lines, '新功能', groups.features)
  appendGroup(lines, '问题修复', groups.fixes)
  appendGroup(lines, '其他变更', groups.others)

  if (lines[lines.length - 1] === '') {
    lines.pop()
  }

  lines.push('')
  lines.push(INSTALL_NOTES)
  lines.push('')

  if (options.previousTag) {
    lines.push(
      `**完整变更**：https://github.com/${options.repo}/compare/${options.previousTag}...${options.tag}`
    )
  } else {
    lines.push(
      `**发布地址**：https://github.com/${options.repo}/releases/tag/${options.tag}`
    )
  }

  return `${lines.join('\n')}\n`
}

export function findPreviousTag(
  currentTag: string,
  tags: string[]
): string | null {
  const candidates = tags.filter((tag) => tag && tag !== currentTag)
  candidates.sort(compareVersionsDesc)
  return candidates[0] ?? null
}

function versionParts(tag: string): number[] {
  return tag
    .replace(/^v/, '')
    .split(/[.-]/)
    .map((part) => {
      const value = Number.parseInt(part, 10)
      return Number.isNaN(value) ? 0 : value
    })
}

function compareVersionsDesc(a: string, b: string): number {
  const left = versionParts(a)
  const right = versionParts(b)
  const length = Math.max(left.length, right.length)

  for (let index = 0; index < length; index += 1) {
    const diff = (right[index] ?? 0) - (left[index] ?? 0)
    if (diff !== 0) return diff
  }

  return 0
}

export function readManualNotes(rootDir: string): string | null {
  const path = join(rootDir, 'RELEASE_NOTES.md')
  if (!existsSync(path)) return null
  const content = readFileSync(path, 'utf8').trim()
  return content ? content : null
}

export function readRootVersion(rootDir: string): string {
  const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8')) as {
    version?: string
  }
  return String(pkg.version ?? '')
}

function readTags(rootDir: string): string[] {
  const output = execFileSync(
    'git',
    ['tag', '--list', 'v*', '--sort=-v:refname'],
    { cwd: rootDir, encoding: 'utf8' }
  )
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function readCommits(rootDir: string, previousTag: string | null): string[] {
  const range = previousTag ? `${previousTag}..HEAD` : 'HEAD'
  const output = execFileSync(
    'git',
    ['log', range, '--no-merges', '--pretty=format:%s'],
    { cwd: rootDir, encoding: 'utf8' }
  )
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function parseArgs(argv: string[]): Map<string, string> {
  const map = new Map<string, string>()

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (!arg.startsWith('--')) continue
    const key = arg.slice(2)
    const next = argv[index + 1]
    if (next && !next.startsWith('--')) {
      map.set(key, next)
      index += 1
    } else {
      map.set(key, '')
    }
  }

  return map
}

function main(): void {
  const root = repoRoot()
  const args = parseArgs(process.argv.slice(2))

  const version = args.get('version') || readRootVersion(root)
  const tag = args.get('tag') || `v${version}`
  const repo = args.get('repo') || 'huangxd-/NetEaseHub'
  const out = args.get('out') || 'release-notes.md'
  const manualNotes = readManualNotes(root)

  const previousTag = args.has('previous-tag')
    ? args.get('previous-tag') || null
    : findPreviousTag(tag, readTags(root))

  const commits = manualNotes ? [] : readCommits(root, previousTag)

  const notes = buildReleaseNotes({
    version,
    tag,
    repo,
    commits,
    previousTag,
    manualNotes
  })

  writeFileSync(resolve(root, out), notes, 'utf8')
  process.stdout.write(notes)
}

const entry = process.argv[1] ? resolve(process.argv[1]) : ''
if (entry === fileURLToPath(import.meta.url)) {
  main()
}
