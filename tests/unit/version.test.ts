import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildAutoReleaseInfo,
  formatAutoReleaseOutput,
  isNewVersion,
  readVersionSources,
  tagForVersion,
  validateVersionConsistency
} from '../../scripts/version'

function writeFixture(
  root: string,
  rootVersion: string,
  mobileVersion: string,
  appVersion: string
): void {
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'neteasehub', version: rootVersion })
  )
  mkdirSync(join(root, 'apps/mobile'), { recursive: true })
  writeFileSync(
    join(root, 'apps/mobile/package.json'),
    JSON.stringify({ name: '@neteasehub/mobile', version: mobileVersion })
  )
  writeFileSync(
    join(root, 'apps/mobile/app.json'),
    JSON.stringify({ expo: { name: 'NetEaseHub', version: appVersion } })
  )
}

function fixtureRoot(): string {
  return mkdtempSync(join(tmpdir(), 'neteasehub-version-'))
}

describe('version helpers', () => {
  it('normalizes version tags', () => {
    expect(tagForVersion('0.3.0')).toBe('v0.3.0')
    expect(tagForVersion('v0.3.0')).toBe('v0.3.0')
  })

  it('detects whether a version already has a tag', () => {
    expect(isNewVersion('0.3.0', ['v0.1.0', 'v0.2.0'])).toBe(true)
    expect(isNewVersion('0.3.0', ['v0.3.0'])).toBe(false)
  })

  it('accepts consistent versions across all three files', () => {
    const root = fixtureRoot()
    writeFixture(root, '0.3.0', '0.3.0', '0.3.0')

    const result = validateVersionConsistency(readVersionSources(root))
    expect(result.ok).toBe(true)
    expect(result.version).toBe('0.3.0')
    expect(result.errors).toEqual([])
  })

  it('rejects a mismatched mobile package version', () => {
    const root = fixtureRoot()
    writeFixture(root, '0.3.0', '0.2.0', '0.3.0')

    const result = validateVersionConsistency(readVersionSources(root))
    expect(result.ok).toBe(false)
    expect(result.errors.join('\n')).toContain('apps/mobile/package.json')
  })

  it('rejects a mismatched app.json version', () => {
    const root = fixtureRoot()
    writeFixture(root, '0.3.0', '0.3.0', '0.1.0')

    const result = validateVersionConsistency(readVersionSources(root))
    expect(result.ok).toBe(false)
    expect(result.errors.join('\n')).toContain('apps/mobile/app.json')
  })

  it('rejects invalid semantic versions', () => {
    const result = validateVersionConsistency({
      rootVersion: 'latest',
      mobilePackageVersion: 'latest',
      mobileAppVersion: 'latest'
    })
    expect(result.ok).toBe(false)
    expect(result.errors.join('\n')).toContain('语义化版本')
  })

  it('builds GitHub output for a new version', () => {
    const info = buildAutoReleaseInfo('0.3.0', ['v0.1.0', 'v0.2.0'])
    expect(info).toEqual({ version: '0.3.0', tag: 'v0.3.0', changed: true })
    expect(formatAutoReleaseOutput(info)).toBe(
      'version=0.3.0\ntag=v0.3.0\nchanged=true'
    )
  })

  it('marks an already tagged version as unchanged', () => {
    const info = buildAutoReleaseInfo('0.3.0', ['v0.3.0'])
    expect(info.changed).toBe(false)
    expect(formatAutoReleaseOutput(info)).toContain('changed=false')
  })
})
