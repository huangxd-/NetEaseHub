import { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View
} from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { Asset } from 'expo-asset'
import { setAudioModeAsync } from 'expo-audio'
import * as FileSystem from 'expo-file-system/legacy'
import { Button, Sheet } from './src/components/Common'
import { SourceHosts } from './src/components/SourceHosts'
import { TagWriterHost } from './src/components/TagWriterHost'
import { PreviewProvider } from './src/components/PreviewPlayer'
import { CloudPage } from './src/pages/CloudPage'
import { SearchPage } from './src/pages/SearchPage'
import { SettingsPage } from './src/pages/SettingsPage'
import { TasksPage } from './src/pages/TasksPage'
import { initializeNetease } from './src/services/netease'
import { sourceRuntime } from './src/services/source-runtime'
import { mobileTagWriter } from './src/services/tag-writer'
import { buildTagWriterHtml } from './src/services/tag-writer-html'
import { uploadManager } from './src/services/upload-manager'
import { useMobileStore } from './src/store'
import { colors, radius, spacing } from './src/theme'

type TabId = 'search' | 'cloud' | 'tasks' | 'settings'

const TABS: Array<{ id: TabId; label: string; icon: string }> = [
  { id: 'search', label: '搜索', icon: '⌕' },
  { id: 'cloud', label: '云盘', icon: '☁' },
  { id: 'tasks', label: '任务', icon: '⇅' },
  { id: 'settings', label: '设置', icon: '⚙' }
]

export default function App() {
  const [tab, setTab] = useState<TabId>('search')
  const hydrated = useMobileStore(state => state.hydrated)
  const [ready, setReady] = useState(false)
  const [startupError, setStartupError] = useState<string>()

  useEffect(() => {
    let cancelled = false
    async function bootstrap() {
      try {
        await useMobileStore.getState().hydrate()
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const asset = Asset.fromModule(require('./assets/taglib-web.wasm'))
        await asset.downloadAsync()
        const wasmBase64 = await FileSystem.readAsStringAsync(asset.localUri ?? asset.uri, {
          encoding: FileSystem.EncodingType.Base64
        })
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const bundleAsset = Asset.fromModule(require('./assets/taglib-browser.js.txt'))
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const wrapperAsset = Asset.fromModule(require('./assets/taglib-wrapper.js.txt'))
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const forgeAsset = Asset.fromModule(require('./assets/runtime-forge.js.txt'))
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const pakoAsset = Asset.fromModule(require('./assets/runtime-pako.js.txt'))
        await Promise.all([
          bundleAsset.downloadAsync(),
          wrapperAsset.downloadAsync(),
          forgeAsset.downloadAsync(),
          pakoAsset.downloadAsync()
        ])
        const [bundleSource, wrapperSource, forgeSource, pakoSource] = await Promise.all([
          FileSystem.readAsStringAsync(bundleAsset.localUri ?? bundleAsset.uri),
          FileSystem.readAsStringAsync(wrapperAsset.localUri ?? wrapperAsset.uri),
          FileSystem.readAsStringAsync(forgeAsset.localUri ?? forgeAsset.uri),
          FileSystem.readAsStringAsync(pakoAsset.localUri ?? pakoAsset.uri)
        ])
        mobileTagWriter.configure(
          buildTagWriterHtml(bundleSource, wrapperSource, wasmBase64)
        )
        sourceRuntime.setLibraries({ forge: forgeSource, pako: pakoSource })
        uploadManager.initialize()
        await setAudioModeAsync({
          playsInSilentMode: true,
          shouldPlayInBackground: false,
          shouldRouteThroughEarpiece: false
        }).catch(() => undefined)
        const auth = await initializeNetease().catch(() => undefined)
        if (!cancelled && auth?.loggedIn) {
          await useMobileStore.getState().setAuth(auth)
        }
      } catch (error) {
        if (!cancelled) {
          setStartupError(error instanceof Error ? error.message : '移动端初始化失败')
        }
      } finally {
        if (!cancelled) setReady(true)
      }
    }
    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [])

  if (!ready || !hydrated) {
    return (
      <SafeAreaView style={styles.loading}>
        <StatusBar style="light" />
        <View style={styles.brandMark}>
          <Text style={styles.brandIcon}>♫</Text>
        </View>
        <Text style={styles.brandTitle}>NetEaseHub</Text>
        <Text style={styles.brandSubtitle}>正在准备搜索、试听与上传引擎…</Text>
        {startupError ? (
          <Text style={styles.startupError}>{startupError}</Text>
        ) : (
          <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.xl }} />
        )}
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.shell}>
      <StatusBar style="light" />
      <PreviewProvider>
        <View style={styles.content}>
          {tab === 'search' ? <SearchPage /> : null}
          {tab === 'cloud' ? <CloudPage /> : null}
          {tab === 'tasks' ? <TasksPage /> : null}
          {tab === 'settings' ? <SettingsPage /> : null}
        </View>
        <TabBar active={tab} onChange={setTab} />
        <SourceHosts />
        <TagWriterHost />
        <DisclaimerGate />
      </PreviewProvider>
    </SafeAreaView>
  )
}

function DisclaimerGate() {
  const accepted = useMobileStore(state => state.settings.disclaimerAccepted)
  const updateSettings = useMobileStore(state => state.updateSettings)
  return (
    <Sheet
      onClose={() => undefined}
      title="使用前请阅读"
      visible={!accepted}
    >
      <View style={styles.disclaimerBox}>
        <Text style={styles.disclaimerTitle}>非官方网易云音乐工具</Text>
        <Text style={styles.disclaimerText}>
          NetEaseHub 使用非官方接口，与网易云音乐、洛雪音乐助手无隶属关系。接口和第三方音源脚本可能随时失效。
        </Text>
        <Text style={styles.disclaimerText}>
          请只搜索、试听和上传你有权使用的内容。不要上传受 DRM 保护、未授权或来源不明的音频。
        </Text>
        <Text style={styles.disclaimerText}>
          洛雪音源脚本属于第三方代码，可访问外部网络。请只导入可信来源，并自行承担使用风险。
        </Text>
        <Text style={styles.disclaimerText}>
          登录 Cookie 保存在系统 Keychain / Keystore；应用不会与桌面端同步账号、设置或任务。
        </Text>
      </View>
      <Button onPress={() => void updateSettings({ disclaimerAccepted: true })}>
        我已阅读并接受
      </Button>
    </Sheet>
  )
}

function TabBar({
  active,
  onChange
}: {
  active: TabId
  onChange: (tab: TabId) => void
}) {
  return (
    <View style={styles.tabBar}>
      {TABS.map(tab => {
        const selected = tab.id === active
        return (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            key={tab.id}
            onPress={() => onChange(tab.id)}
            style={({ pressed }) => [
              styles.tab,
              selected && styles.tabActive,
              pressed && styles.tabPressed
            ]}
          >
            <Text style={[styles.tabIcon, selected && styles.tabTextActive]}>{tab.icon}</Text>
            <Text style={[styles.tabLabel, selected && styles.tabTextActive]}>{tab.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, minHeight: 0 },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    padding: spacing.xl
  },
  brandMark: {
    width: 74,
    height: 74,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: '#6e263b'
  },
  brandIcon: { color: colors.accent, fontSize: 38, fontWeight: '800' },
  brandTitle: { color: colors.text, fontSize: 28, fontWeight: '800', marginTop: spacing.lg },
  brandSubtitle: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 20,
    marginTop: spacing.sm,
    textAlign: 'center'
  },
  startupError: {
    color: colors.danger,
    fontSize: 12,
    lineHeight: 18,
    marginTop: spacing.lg,
    textAlign: 'center'
  },
  tabBar: {
    flexDirection: 'row',
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface
  },
  tab: {
    flex: 1,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    gap: 2
  },
  tabActive: { backgroundColor: colors.accentSoft },
  tabPressed: { opacity: 0.7 },
  tabIcon: { color: colors.textMuted, fontSize: 19, fontWeight: '800' },
  tabLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  tabTextActive: { color: colors.accent },
  disclaimerBox: { gap: spacing.md },
  disclaimerTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  disclaimerText: { color: colors.textMuted, fontSize: 12, lineHeight: 19 }
})
