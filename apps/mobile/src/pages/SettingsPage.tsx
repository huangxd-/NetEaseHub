import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native'
import * as FileSystem from 'expo-file-system/legacy'
import type { AppSettings, Quality, SourceScriptInfo } from '@neteasehub/shared'
import {
  PROVIDERS,
  QUALITY_LABELS,
  QUALITY_ORDER,
  RELEASE_URL
} from '@neteasehub/shared'
import { Badge, Button, Card, Cover, SectionTitle, TextField, ToggleRow } from '../components/Common'
import { LoginSheet } from '../components/LoginSheet'
import { SourceImportSheet } from '../components/SourceImportSheet'
import { getCurrentAuth, logoutNetease } from '../services/netease'
import { searchTracks } from '../services/search'
import { logError, logInfo, shareLogs } from '../services/log'
import { useMobileStore } from '../store'
import { colors, radius, spacing } from '../theme'

const PREVIEW_QUALITIES: Quality[] = ['128k', '320k', 'flac', 'flac24bit']

export function SettingsPage() {
  const settings = useMobileStore(state => state.settings)
  const sources = useMobileStore(state => state.sources)
  const auth = useMobileStore(state => state.auth)
  const updateSettings = useMobileStore(state => state.updateSettings)
  const setSources = useMobileStore(state => state.setSources)
  const setAuth = useMobileStore(state => state.setAuth)
  const [loginOpen, setLoginOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [lyricsApi, setLyricsApi] = useState(settings.customLyricsApiUrl)
  const [coverApi, setCoverApi] = useState(settings.customCoverApiUrl)
  const [savingApis, setSavingApis] = useState(false)
  const [diagnosing, setDiagnosing] = useState(false)
  const [diagnostics, setDiagnostics] = useState<string>()
  const [cleaning, setCleaning] = useState(false)

  useEffect(() => setLyricsApi(settings.customLyricsApiUrl), [settings.customLyricsApiUrl])
  useEffect(() => setCoverApi(settings.customCoverApiUrl), [settings.customCoverApiUrl])

  const enabledSources = sources.filter(source => source.enabled).length
  const tempDirectory = `${FileSystem.cacheDirectory}neteasehub`

  const patch = (value: Partial<AppSettings>) => {
    void updateSettings(value)
  }

  const saveApis = async () => {
    const lyrics = lyricsApi.trim()
    const cover = coverApi.trim()
    const valid = (value: string) => !value || /^https?:\/\/\S+$/i.test(value)
    if (!valid(lyrics) || !valid(cover)) {
      Alert.alert('接口地址无效', '接口地址必须以 http:// 或 https:// 开头')
      return
    }
    setSavingApis(true)
    try {
      await updateSettings({
        customLyricsApiUrl: lyrics,
        customCoverApiUrl: cover
      })
      Alert.alert('已保存', '歌词与封面补全接口已更新')
    } finally {
      setSavingApis(false)
    }
  }

  const addSource = async (source: SourceScriptInfo) => {
    await setSources([...sources, { ...source, priority: sources.length }])
    logInfo(`导入音源：${source.name}`)
  }

  const toggleSource = (id: string, enabled: boolean) => {
    void setSources(
      sources.map(source => (source.id === id ? { ...source, enabled } : source))
    )
  }

  const moveSource = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= sources.length) return
    const next = sources.slice()
    ;[next[index], next[target]] = [next[target], next[index]]
    void setSources(next)
  }

  const removeSource = (source: SourceScriptInfo) => {
    Alert.alert('删除音源', `确定删除「${source.name}」？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void setSources(sources.filter(item => item.id !== source.id))
          logInfo(`删除音源：${source.name}`)
        }
      }
    ])
  }

  const logout = () => {
    Alert.alert('退出登录', '将清除系统安全存储中的网易云 Cookie 与上传会话。', [
      { text: '取消', style: 'cancel' },
      {
        text: '退出',
        style: 'destructive',
        onPress: async () => {
          await logoutNetease()
          await setAuth({ loggedIn: false })
          Alert.alert('已退出登录')
        }
      }
    ])
  }

  const verifyLogin = async () => {
    try {
      const state = await getCurrentAuth()
      await setAuth(state)
      Alert.alert(state.loggedIn ? '登录态有效' : '登录态已失效')
    } catch (error) {
      Alert.alert('校验失败', error instanceof Error ? error.message : '未知错误')
    }
  }

  const cleanCache = async () => {
    setCleaning(true)
    try {
      await FileSystem.deleteAsync(tempDirectory, { idempotent: true })
      Alert.alert('缓存已清理', '已删除临时下载文件和残留标签写入文件')
    } catch (error) {
      Alert.alert('清理失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setCleaning(false)
    }
  }

  const runDiagnostics = async () => {
    setDiagnosing(true)
    const report: string[] = []
    try {
      const state = await getCurrentAuth().catch(error => ({
        loggedIn: false,
        error: error instanceof Error ? error.message : String(error)
      }))
      report.push(
        `网易云登录：${
          'loggedIn' in state && state.loggedIn
            ? `有效（${'profile' in state ? state.profile?.nickname ?? '未知用户' : '未知用户'}）`
            : `未登录${'error' in state ? ` / ${state.error}` : ''}`
        }`
      )
      for (const provider of PROVIDERS) {
        try {
          const [result] = await searchTracks('周杰伦', provider.id, 1, 1)
          report.push(
            `${provider.name}：${result && 'error' in result && result.error ? `失败 / ${result.error}` : `可用 / ${result?.list.length ?? 0} 条`}`
          )
        } catch (error) {
          report.push(
            `${provider.name}：失败 / ${error instanceof Error ? error.message : String(error)}`
          )
        }
      }
      for (const source of sources) {
        const providers = PROVIDERS.filter(item => source.capabilities?.[item.id]?.length)
          .map(item => item.shortName)
          .join('、')
        report.push(
          `音源 ${source.name}：${source.enabled ? '已启用' : '已停用'} / ${providers || '暂无平台能力'}${source.lastError ? ` / ${source.lastError}` : ''}`
        )
      }
      report.push(`临时目录：${tempDirectory}`)
      report.push(`发布页：${RELEASE_URL}`)
      setDiagnostics(report.join('\n'))
      logInfo('诊断完成')
    } catch (error) {
      logError(error, '诊断失败')
      setDiagnostics(`诊断失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setDiagnosing(false)
    }
  }

  const exportLogs = async () => {
    try {
      await shareLogs(diagnostics)
    } catch (error) {
      Alert.alert('导出失败', error instanceof Error ? error.message : '未知错误')
    }
  }

  const sourceSummary = useMemo(() => {
    if (!sources.length) return '尚未导入音源'
    return `${enabledSources}/${sources.length} 个已启用`
  }, [enabledSources, sources.length])

  return (
    <View style={styles.page}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={styles.eyebrow}>NETEASEHUB MOBILE 0.1.0</Text>
          <Text style={styles.heading}>设置</Text>
          <Text style={styles.subheading}>
            登录、音源、写标签和诊断信息均保存在本机，不会与桌面端同步。
          </Text>
        </View>

        <SettingSection title="网易云账号" subtitle="扫码登录后使用云盘、匹配与上传">
          {auth.loggedIn ? (
            <Card style={styles.account}>
              <Cover size={46} uri={auth.profile?.avatarUrl} />
              <View style={{ flex: 1 }}>
                <Text style={styles.accountName}>{auth.profile?.nickname ?? '网易云用户'}</Text>
                <Text style={styles.accountMeta}>UID {auth.profile?.userId ?? '--'}</Text>
                <Badge tone="success">已登录</Badge>
              </View>
              <View style={styles.actionColumn}>
                <Button onPress={() => void verifyLogin()} variant="secondary">
                  校验
                </Button>
                <Button onPress={logout} variant="danger">
                  退出
                </Button>
              </View>
            </Card>
          ) : (
            <View style={styles.inline}>
              <Text style={styles.inlineText}>尚未登录网易云音乐，云盘与上传不可用。</Text>
              <Button onPress={() => setLoginOpen(true)}>扫码登录</Button>
            </View>
          )}
        </SettingSection>

        <SettingSection title="上传默认值" subtitle="可以在每次上传前再次调整">
          <Text style={styles.fieldLabel}>默认上传音质</Text>
          <QualityRow
            onSelect={quality => patch({ defaultQuality: quality })}
            selected={settings.defaultQuality}
            values={['auto', ...QUALITY_ORDER]}
          />
          <Text style={styles.fieldLabel}>试听音质</Text>
          <QualityRow
            onSelect={quality => patch({ previewQuality: quality as Quality })}
            selected={settings.previewQuality}
            values={PREVIEW_QUALITIES}
          />
          <ToggleRow
            description="使用来源封面、音源脚本或自定义接口补全并写入文件"
            label="默认写入封面"
            onValueChange={writeCover => patch({ writeCover })}
            value={settings.writeCover}
          />
          <ToggleRow
            description="只写入带时间轴的同步 LRC"
            label="默认写入歌词"
            onValueChange={writeLyrics => patch({ writeLyrics })}
            value={settings.writeLyrics}
          />
          <ToggleRow
            description="上传后按标题、歌手和时长高置信度绑定网易云曲目，恢复 SQ / Hi-Res 信息"
            label="上传后自动匹配网易云曲目"
            onValueChange={autoMatchOnUpload => patch({ autoMatchOnUpload })}
            value={settings.autoMatchOnUpload}
          />
          <ToggleRow
            description="相同 MD5 文件默认跳过，可在上传弹窗中手动允许重复"
            label="自动跳过云盘重复文件"
            onValueChange={autoSkipDuplicate => patch({ autoSkipDuplicate })}
            value={settings.autoSkipDuplicate}
          />
          <ToggleRow
            description="关闭后任务完成会立即删除临时音频"
            label="保留临时下载文件"
            onValueChange={keepDownloadedFiles => patch({ keepDownloadedFiles })}
            value={settings.keepDownloadedFiles}
          />
        </SettingSection>

        <SettingSection
          title="歌词与封面补全"
          subtitle="手填与平台来源全部失败后再调用 LRCLIB 和自定义接口"
        >
          <ToggleRow
            description="只采用 syncedLyrics，不写入静态歌词"
            label="启用 LRCLIB 同步歌词"
            onValueChange={lrclibEnabled => patch({ lrclibEnabled })}
            value={settings.lrclibEnabled}
          />
          <Text style={styles.fieldLabel}>自定义歌词接口</Text>
          <TextField
            autoCapitalize="none"
            keyboardType="url"
            onChangeText={setLyricsApi}
            placeholder="https://api.lrc.cx/lyrics"
            value={lyricsApi}
          />
          <Text style={styles.fieldLabel}>自定义封面接口</Text>
          <TextField
            autoCapitalize="none"
            keyboardType="url"
            onChangeText={setCoverApi}
            placeholder="https://api.lrc.cx/cover"
            value={coverApi}
          />
          <Text style={styles.hint}>
            支持 {'{title}'}、{'{artist}'}、{'{album}'}、{'{duration}'}、{'{provider}'}、
            {'{songId}'} 占位符。留空即停用对应接口。
          </Text>
          <Button loading={savingApis} onPress={() => void saveApis()} variant="secondary">
            保存接口
          </Button>
        </SettingSection>

        <SettingSection
          action={
            <Button onPress={() => setImportOpen(true)} variant="secondary">
              导入音源
            </Button>
          }
          subtitle={sourceSummary}
          title="洛雪兼容音源"
        >
          {!sources.length ? (
            <View style={styles.emptySource}>
              <Text style={styles.emptySourceTitle}>还没有音源脚本</Text>
              <Text style={styles.emptySourceText}>
                搜索与专辑解析可用，但试听、下载和上传需要至少一个启用的音源。
              </Text>
            </View>
          ) : (
            sources.map((source, index) => (
              <SourceCard
                index={index}
                key={source.id}
                onMove={direction => moveSource(index, direction)}
                onRemove={() => removeSource(source)}
                onToggle={enabled => toggleSource(source.id, enabled)}
                source={source}
                total={sources.length}
              />
            ))
          )}
        </SettingSection>

        <SettingSection title="存储与诊断" subtitle="日志会隐藏 Cookie、上传凭证和接口密钥">
          <Text style={styles.hint}>临时目录：{tempDirectory}</Text>
          <View style={styles.buttonRow}>
            <Button loading={cleaning} onPress={() => void cleanCache()} variant="secondary">
              清理临时文件
            </Button>
            <Button loading={diagnosing} onPress={() => void runDiagnostics()} variant="secondary">
              运行诊断
            </Button>
            <Button onPress={() => void exportLogs()} variant="ghost">
              导出日志
            </Button>
          </View>
          {diagnostics ? <Text selectable style={styles.diagnostics}>{diagnostics}</Text> : null}
        </SettingSection>

        <SettingSection title="合规说明" subtitle="非官方工具，仅用于上传你有权使用的内容">
          <Text style={styles.disclaimer}>
            NetEaseHub 与网易云音乐、洛雪音乐助手无隶属关系。应用使用非官方接口，可能随平台调整而失效。
            请勿上传未经授权、受 DRM 保护或来源不明的音频。音源脚本属于第三方代码，请自行评估风险。
          </Text>
          <ToggleRow
            description="关闭后会再次显示首次启动风险提示"
            label="已阅读并接受使用风险"
            onValueChange={disclaimerAccepted => patch({ disclaimerAccepted })}
            value={settings.disclaimerAccepted}
          />
          <Text style={styles.release}>版本更新：{RELEASE_URL}</Text>
        </SettingSection>
      </ScrollView>

      <LoginSheet onClose={() => setLoginOpen(false)} visible={loginOpen} />
      <SourceImportSheet
        onClose={() => setImportOpen(false)}
        onImport={addSource}
        visible={importOpen}
      />
    </View>
  )
}

function SettingSection({
  title,
  subtitle,
  action,
  children
}: {
  title: string
  subtitle?: string
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <View style={styles.section}>
      <SectionTitle right={action} subtitle={subtitle} title={title} />
      <Card style={styles.sectionCard}>{children}</Card>
    </View>
  )
}

function QualityRow({
  values,
  selected,
  onSelect
}: {
  values: Array<Quality | 'auto'>
  selected: Quality | 'auto'
  onSelect: (value: Quality | 'auto') => void
}) {
  return (
    <View style={styles.qualityRow}>
      {values.map(value => (
        <Button
          key={value}
          onPress={() => onSelect(value)}
          style={styles.qualityButton}
          variant={selected === value ? 'primary' : 'secondary'}
        >
          {value === 'auto' ? '自动' : QUALITY_LABELS[value]}
        </Button>
      ))}
    </View>
  )
}

function SourceCard({
  source,
  index,
  total,
  onMove,
  onToggle,
  onRemove
}: {
  source: SourceScriptInfo
  index: number
  total: number
  onMove: (direction: -1 | 1) => void
  onToggle: (enabled: boolean) => void
  onRemove: () => void
}) {
  const capabilities = PROVIDERS.flatMap(provider => {
    const qualities = source.capabilities?.[provider.id]
    return qualities?.length ? [`${provider.shortName} ${qualities.map(q => QUALITY_LABELS[q]).join('/')}`] : []
  })
  return (
    <View style={styles.sourceCard}>
      <View style={styles.sourceTop}>
        <View style={{ flex: 1 }}>
          <View style={styles.sourceTitleRow}>
            <Text numberOfLines={1} style={styles.sourceName}>
              {source.name}
            </Text>
            {source.version ? <Badge>v{source.version}</Badge> : null}
            <Badge tone={source.enabled ? 'success' : 'warning'}>
              {source.enabled ? '已启用' : '已停用'}
            </Badge>
          </View>
          <Text numberOfLines={2} style={styles.sourceDescription}>
            {source.description || '洛雪兼容自定义音源脚本'}
            {source.author ? ` · ${source.author}` : ''}
          </Text>
        </View>
        <Button onPress={onRemove} variant="ghost">
          ✕
        </Button>
      </View>
      <View style={styles.capabilities}>
        {capabilities.length ? (
          capabilities.map(item => <Badge key={item}>{item}</Badge>)
        ) : (
          <Text style={styles.hint}>正在等待 WebView 初始化平台能力…</Text>
        )}
      </View>
      {source.lastError ? <Text style={styles.sourceError}>{source.lastError}</Text> : null}
      <View style={styles.sourceActions}>
        <ToggleRow
          label="启用此音源"
          onValueChange={onToggle}
          value={source.enabled}
        />
        <View style={styles.orderButtons}>
          <Button disabled={index === 0} onPress={() => onMove(-1)} variant="secondary">
            ↑
          </Button>
          <Button disabled={index === total - 1} onPress={() => onMove(1)} variant="secondary">
            ↓
          </Button>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: {
    padding: spacing.lg,
    paddingBottom: 180,
    gap: spacing.xl
  },
  header: { gap: spacing.xs, paddingTop: spacing.sm },
  eyebrow: { color: colors.accent, fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  heading: { color: colors.text, fontSize: 30, fontWeight: '800' },
  subheading: { color: colors.textMuted, fontSize: 12, lineHeight: 19 },
  section: { gap: spacing.sm },
  sectionCard: { gap: spacing.md },
  account: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  accountName: { color: colors.text, fontSize: 15, fontWeight: '700' },
  accountMeta: { color: colors.textMuted, fontSize: 11, marginVertical: 3 },
  actionColumn: { gap: spacing.xs },
  inline: { gap: spacing.md },
  inlineText: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  fieldLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  qualityRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  qualityButton: { minHeight: 34, paddingHorizontal: spacing.md },
  hint: { color: colors.textMuted, fontSize: 11, lineHeight: 17 },
  emptySource: {
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    gap: spacing.xs
  },
  emptySourceTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  emptySourceText: { color: colors.textMuted, fontSize: 11, lineHeight: 17 },
  sourceCard: {
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border
  },
  sourceTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  sourceTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' },
  sourceName: { color: colors.text, fontSize: 14, fontWeight: '700', maxWidth: '70%' },
  sourceDescription: { color: colors.textMuted, fontSize: 11, lineHeight: 17, marginTop: 4 },
  capabilities: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  sourceError: { color: colors.danger, fontSize: 10, lineHeight: 15 },
  sourceActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  orderButtons: { flexDirection: 'row', gap: spacing.xs },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  diagnostics: {
    color: colors.textMuted,
    backgroundColor: colors.background,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    fontSize: 10,
    lineHeight: 16
  },
  disclaimer: { color: colors.textMuted, fontSize: 12, lineHeight: 19 },
  release: { color: colors.textMuted, fontSize: 10 }
})
