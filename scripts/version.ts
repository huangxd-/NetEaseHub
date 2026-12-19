import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface VersionSources {
  rootVersion: string
  mobilePackageVersion: string
  mobileAppVersion: string
}

export interface VersionCheckResult {
  ok: boolean
  version: string
  errors: string[]
}

export interface AutoReleaseInfo {
  version: string
  tag: string
  changed: boolean
}

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

export function repoRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..')
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'))
}

export function readVersionSources(rootDir = repoRoot()): VersionSources {
  const rootPkg = readJson(join(rootDir, 'package.json')) as { version?: string }
  const mobilePkg = readJson(join(rootDir, 'apps/mobile/package.json')) as {
    version?: string
  }
  const appJson = readJson(join(rootDir, 'apps/mobile/app.json')) as {
    expo?: { version?: string }
  }

  return {
    rootVersion: String(rootPkg.version ?? ''),
    mobilePackageVersion: String(mobilePkg.version ?? ''),
    mobileAppVersion: String(appJson.expo?.version ?? '')
  }
}

export function validateVersionConsistency(
  sources: VersionSources
): VersionCheckResult {
  const errors: string[] = []
  const version = sources.rootVersion

  if (!SEMVER.test(version)) {
    errors.push(`根 package.json 版本号 "${version}" 不是合法的语义化版本`)
  }
  if (sources.mobilePackageVersion !== version) {
    errors.push(
      `apps/mobile/package.json 版本 ${sources.mobilePackageVersion} 与根 package.json ${version} 不一致`
    )
  }
  if (sources.mobileAppVersion !== version) {
    errors.push(
      `apps/mobile/app.json expo.version ${sources.mobileAppVersion} 与根 package.json ${version} 不一致`
    )
  }

  return { ok: errors.length === 0, version, errors }
}

export function tagForVersion(version: string): string {
  return `v${version.replace(/^v/, '')}`
}

export function isNewVersion(version: string, tags: string[]): boolean {
  return !tags.includes(tagForVersion(version))
}

export function buildAutoReleaseInfo(
  version: string,
  tags: string[]
): AutoReleaseInfo {
  const tag = tagForVersion(version)
  return { version, tag, changed: !tags.includes(tag) }
}

export function formatAutoReleaseOutput(info: AutoReleaseInfo): string {
  return `version=${info.version}\ntag=${info.tag}\nchanged=${info.changed}`
}

export function listReleaseTags(rootDir = repoRoot()): string[] {
  const output = execFileSync('git', ['tag', '--list', 'v*'], {
    cwd: rootDir,
    encoding: 'utf8'
  })
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function main(): void {
  const root = repoRoot()
  const check = validateVersionConsistency(readVersionSources(root))

  if (!check.ok) {
    for (const error of check.errors) {
      console.error(`[version] ${error}`)
    }
    process.exit(1)
  }

  if (process.argv.slice(2).includes('--auto')) {
    const info = buildAutoReleaseInfo(check.version, listReleaseTags(root))
    process.stdout.write(`${formatAutoReleaseOutput(info)}\n`)
    return
  }

  process.stdout.write(`${check.version}\n`)
}

const entry = process.argv[1] ? resolve(process.argv[1]) : ''
if (entry === fileURLToPath(import.meta.url)) {
  main()
}
