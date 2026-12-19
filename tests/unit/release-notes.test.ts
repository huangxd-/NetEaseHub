import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildReleaseNotes,
  categorizeCommits,
  findPreviousTag,
  formatCommit,
  readManualNotes
} from '../../scripts/release-notes'

describe('categorizeCommits', () => {
  it('groups features, fixes and other changes', () => {
    const groups = categorizeCommits([
      'feat: 新增歌词补全',
      'feat(search): 支持歌手搜索',
      'fix: 修复云盘删除',
      'perf(api): 优化上传速度',
      'chore: 更新依赖',
      'docs: 补充说明'
    ])

    expect(groups.features).toEqual(['新增歌词补全', '[search] 支持歌手搜索'])
    expect(groups.fixes).toEqual(['修复云盘删除', '[api] 优化上传速度'])
    expect(groups.others).toEqual(['更新依赖', '补充说明'])
  })

  it('skips merge commits', () => {
    const groups = categorizeCommits(['Merge branch main', 'fix: 修复问题'])
    expect(groups.fixes).toEqual(['修复问题'])
    expect(groups.others).toEqual([])
  })

  it('keeps non-conventional subjects in other changes', () => {
    const groups = categorizeCommits(['修复了一个没有前缀的问题'])
    expect(groups.others).toEqual(['修复了一个没有前缀的问题'])
  })
})

describe('formatCommit', () => {
  it('strips conventional prefixes and keeps scopes', () => {
    expect(formatCommit('fix(e2e): 预装 Electron')).toBe('[e2e] 预装 Electron')
    expect(formatCommit('feat: 新功能')).toBe('新功能')
    expect(formatCommit('修复问题')).toBe('修复问题')
  })
})

describe('findPreviousTag', () => {
  it('returns the newest tag excluding the current one', () => {
    expect(findPreviousTag('v0.3.0', ['v0.1.0', 'v0.3.0', 'v0.2.0'])).toBe(
      'v0.2.0'
    )
  })

  it('returns null when there is no previous tag', () => {
    expect(findPreviousTag('v0.1.0', ['v0.1.0'])).toBeNull()
  })
})

describe('buildReleaseNotes', () => {
  it('renders groups, install notes and a compare link', () => {
    const notes = buildReleaseNotes({
      version: '0.3.0',
      tag: 'v0.3.0',
      repo: 'huangxd-/NetEaseHub',
      previousTag: 'v0.2.0',
      commits: ['feat: 新功能', 'fix: 修复', 'chore: 杂项']
    })

    expect(notes).toContain('### 新功能')
    expect(notes).toContain('### 问题修复')
    expect(notes).toContain('### 其他变更')
    expect(notes).toContain('下载与安装说明')
    expect(notes).toContain(
      'https://github.com/huangxd-/NetEaseHub/compare/v0.2.0...v0.3.0'
    )
  })

  it('marks the first release when there is no previous tag', () => {
    const notes = buildReleaseNotes({
      version: '0.1.0',
      tag: 'v0.1.0',
      repo: 'huangxd-/NetEaseHub',
      previousTag: null,
      commits: ['feat: 首个功能']
    })

    expect(notes).toContain('首个正式版本')
    expect(notes).toContain('releases/tag/v0.1.0')
  })

  it('uses manual notes verbatim', () => {
    const notes = buildReleaseNotes({
      version: '0.3.0',
      tag: 'v0.3.0',
      repo: 'huangxd-/NetEaseHub',
      commits: ['feat: x'],
      manualNotes: '# 自定义\n\n手写内容'
    })

    expect(notes.trim()).toBe('# 自定义\n\n手写内容')
  })
})

describe('readManualNotes', () => {
  it('reads RELEASE_NOTES.md when present', () => {
    const root = mkdtempSync(join(tmpdir(), 'neteasehub-notes-'))
    writeFileSync(join(root, 'RELEASE_NOTES.md'), '  手写发布说明  \n')
    expect(readManualNotes(root)).toBe('手写发布说明')
  })

  it('returns null when the file is absent or empty', () => {
    const root = mkdtempSync(join(tmpdir(), 'neteasehub-notes-'))
    expect(readManualNotes(root)).toBeNull()

    writeFileSync(join(root, 'RELEASE_NOTES.md'), '   \n')
    expect(readManualNotes(root)).toBeNull()
  })
})
