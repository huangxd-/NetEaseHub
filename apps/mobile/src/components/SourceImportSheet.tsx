import { useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system/legacy'
import type { SourceScriptInfo } from '@neteasehub/shared'
import { fetchSourceFromUrl, importSourceText } from '../services/source-runtime'
import { colors, spacing } from '../theme'
import { Button, Sheet, TextField } from './Common'

type ImportMode = 'url' | 'file' | 'text'

export function SourceImportSheet({
  visible,
  onClose,
  onImport
}: {
  visible: boolean
  onClose: () => void
  onImport: (source: SourceScriptInfo) => Promise<void>
}) {
  const [mode, setMode] = useState<ImportMode>('url')
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(false)

  const importUrl = async () => {
    if (!url.trim()) return
    setLoading(true)
    try {
      await onImport(await fetchSourceFromUrl(url.trim()))
      setUrl('')
      Alert.alert('音源已导入', '脚本会在后台 WebView 中初始化，稍后可在列表中查看平台能力。')
      onClose()
    } catch (error) {
      Alert.alert('导入失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setLoading(false)
    }
  }

  const importFile = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['text/plain', 'application/javascript', 'application/json', 'text/javascript'],
        copyToCacheDirectory: true
      })
      if (picked.canceled || !picked.assets[0]) return
      const value = await FileSystem.readAsStringAsync(picked.assets[0].uri)
      setLoading(true)
      await onImport(await importSourceText(value, picked.assets[0].name))
      Alert.alert('音源已导入', picked.assets[0].name)
      onClose()
    } catch (error) {
      Alert.alert('导入失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setLoading(false)
    }
  }

  const importText = async () => {
    if (!text.trim()) return
    setLoading(true)
    try {
      await onImport(await importSourceText(text))
      setText('')
      Alert.alert('音源已导入', '脚本会在后台 WebView 中初始化。')
      onClose()
    } catch (error) {
      Alert.alert('导入失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Sheet
      footer={
        <>
          <Button onPress={onClose} style={{ flex: 1 }} variant="secondary">
            取消
          </Button>
          <Button
            loading={loading}
            onPress={() =>
              void (mode === 'url' ? importUrl() : mode === 'file' ? importFile() : importText())
            }
            style={{ flex: 1.5 }}
          >
            {mode === 'file' ? '选择文件' : '导入'}
          </Button>
        </>
      }
      onClose={onClose}
      title="导入洛雪兼容音源"
      visible={visible}
    >
      <View style={styles.modes}>
        <ModeButton active={mode === 'url'} label="URL" onPress={() => setMode('url')} />
        <ModeButton active={mode === 'file'} label="本地文件" onPress={() => setMode('file')} />
        <ModeButton active={mode === 'text'} label="粘贴代码" onPress={() => setMode('text')} />
      </View>
      {mode === 'url' ? (
        <>
          <Text style={styles.hint}>输入可直接下载的 HTTP/HTTPS 脚本地址。</Text>
          <TextField
            autoCapitalize="none"
            keyboardType="url"
            onChangeText={setUrl}
            placeholder="https://example.com/lx-source.js"
            value={url}
          />
        </>
      ) : null}
      {mode === 'file' ? (
        <Text style={styles.hint}>
          从「文件」选择 .js / .txt 音源脚本。脚本最多 2 MB，导入后只在本地保存。
        </Text>
      ) : null}
      {mode === 'text' ? (
        <>
          <Text style={styles.hint}>粘贴包含 globalThis.lx 的完整音源脚本。</Text>
          <TextField
            multiline
            onChangeText={setText}
            placeholder="/* LX Music custom source */"
            value={text}
          />
        </>
      ) : null}
      <Text style={styles.warning}>
        音源脚本属于第三方代码，可访问外部网络。请只导入你信任的来源。
      </Text>
    </Sheet>
  )
}

function ModeButton({
  active,
  label,
  onPress
}: {
  active: boolean
  label: string
  onPress: () => void
}) {
  return (
    <Button onPress={onPress} variant={active ? 'primary' : 'secondary'} style={styles.modeButton}>
      {label}
    </Button>
  )
}

const styles = StyleSheet.create({
  modes: { flexDirection: 'row', gap: spacing.sm },
  modeButton: { flex: 1, paddingHorizontal: spacing.sm },
  hint: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  warning: { color: colors.warning, fontSize: 11, lineHeight: 17 }
})
