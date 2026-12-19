import { useEffect, useRef, useState } from 'react'
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import QRCode from 'react-native-qrcode-svg'
import * as Clipboard from 'expo-clipboard'
import type { QrLoginStart } from '@neteasehub/shared'
import { checkQrLogin, loginWithCookie, startQrLogin } from '../services/netease'
import { useMobileStore } from '../store'
import { colors, radius, spacing } from '../theme'
import { Button, Sheet, TextField } from './Common'

type LoginTab = 'qr' | 'cookie'

export function LoginSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const setAuth = useMobileStore(state => state.setAuth)
  const [tab, setTab] = useState<LoginTab>('qr')
  const [qr, setQr] = useState<QrLoginStart>()
  const [status, setStatus] = useState('正在获取登录二维码…')
  const [riskBlocked, setRiskBlocked] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [cookie, setCookie] = useState('')
  const [showCookie, setShowCookie] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [qrNonce, setQrNonce] = useState(0)
  const closeRef = useRef(onClose)

  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!visible) {
      setTab('qr')
      setRiskBlocked(false)
      setError('')
      setCookie('')
      setShowCookie(false)
      return
    }
    if (tab !== 'qr') return

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    setQr(undefined)
    setStatus('正在获取登录二维码…')
    setRiskBlocked(false)
    setScanning(true)

    const poll = async (key: string) => {
      try {
        const checked = await checkQrLogin(key)
        if (cancelled) return
        setStatus(checked.message)
        if (checked.code === 803 && checked.auth) {
          setScanning(false)
          await setAuth(checked.auth)
          Alert.alert('登录成功', checked.auth.profile?.nickname ?? '已登录网易云音乐')
          closeRef.current()
          return
        }
        if (checked.code === 800) {
          setScanning(false)
          return
        }
        if (checked.code === 8821) {
          setScanning(false)
          setRiskBlocked(true)
          return
        }
        timer = setTimeout(() => void poll(key), 2000)
      } catch (pollError) {
        if (cancelled) return
        setStatus(pollError instanceof Error ? pollError.message : '二维码状态检查失败')
        timer = setTimeout(() => void poll(key), 3000)
      }
    }

    const create = async () => {
      try {
        const next = await startQrLogin()
        if (cancelled) return
        setQr(next)
        setStatus('请使用网易云音乐 App 扫码登录')
        timer = setTimeout(() => void poll(next.key), 1500)
      } catch (startError) {
        if (cancelled) return
        setScanning(false)
        setStatus(startError instanceof Error ? startError.message : '无法获取登录二维码')
      }
    }

    void create()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [visible, tab, qrNonce, setAuth])

  const pasteCookie = async () => {
    try {
      const value = await Clipboard.getStringAsync()
      if (!value.trim()) {
        setError('剪贴板中没有可用的 Cookie')
        return
      }
      setCookie(value.trim())
      setError('')
    } catch {
      setError('读取剪贴板失败，请手动粘贴')
    }
  }

  const submitCookie = async () => {
    if (!cookie.trim()) {
      setError('请输入包含 MUSIC_U 的 Cookie')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const auth = await loginWithCookie(cookie)
      await setAuth(auth)
      setCookie('')
      setShowCookie(false)
      Alert.alert('登录成功', auth.profile?.nickname ?? '已登录网易云音乐')
      closeRef.current()
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Cookie 登录失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Sheet
      footer={
        tab === 'qr' ? (
          <>
            <Button onPress={onClose} style={{ flex: 1 }} variant="secondary">
              关闭
            </Button>
            <Button
              onPress={() => setTab('cookie')}
              style={{ flex: 1.4 }}
              variant={riskBlocked ? 'primary' : 'secondary'}
            >
              改用 Cookie 登录
            </Button>
          </>
        ) : (
          <>
            <Button onPress={onClose} style={{ flex: 1 }} variant="secondary">
              取消
            </Button>
            <Button
              loading={submitting}
              onPress={() => void submitCookie()}
              style={{ flex: 1.4 }}
            >
              登录
            </Button>
          </>
        )
      }
      onClose={onClose}
      title="登录网易云音乐"
      visible={visible}
    >
      <View style={styles.tabs}>
        <TabButton active={tab === 'qr'} label="扫码登录" onPress={() => setTab('qr')} />
        <TabButton active={tab === 'cookie'} label="Cookie 登录" onPress={() => setTab('cookie')} />
      </View>

      {tab === 'qr' ? (
        <>
          <View style={styles.qr}>
            {qr ? (
              <View style={styles.qrWhite}>
                <QRCode value={qr.qrUrl} size={216} backgroundColor="#fff" color="#000" />
              </View>
            ) : (
              <View style={styles.qrPlaceholder}>
                <Text style={styles.qrPlaceholderText}>
                  {scanning ? '正在生成二维码…' : '未能生成二维码'}
                </Text>
              </View>
            )}
          </View>
          <Text style={styles.status}>{status}</Text>
          {riskBlocked ? (
            <Text style={styles.risk}>
              网易云对该设备触发了扫码风控。请点击下方「改用 Cookie 登录」粘贴网页版 Cookie。
            </Text>
          ) : null}
          <Text style={styles.hint}>
            登录凭证仅保存在系统 Keychain / Keystore，二维码约 3 分钟有效。
          </Text>
          <Button
            onPress={() => setQrNonce(value => value + 1)}
            style={{ alignSelf: 'center' }}
            variant="ghost"
          >
            刷新二维码
          </Button>
        </>
      ) : (
        <>
          <Text style={styles.hint}>
            在浏览器登录 music.163.com，复制包含 MUSIC_U 的完整 Cookie；也可以只粘贴 MUSIC_U 的值。
          </Text>
          <TextField
            autoCapitalize="none"
            inputStyle={styles.cookieInput}
            multiline
            onChangeText={value => {
              setCookie(value)
              if (error) setError('')
            }}
            placeholder="MUSIC_U=...; __csrf=...;"
            secureTextEntry={!showCookie}
            value={cookie}
          />
          <View style={styles.cookieActions}>
            <Button onPress={() => void pasteCookie()} variant="secondary">
              粘贴
            </Button>
            <Button onPress={() => setShowCookie(value => !value)} variant="ghost">
              {showCookie ? '隐藏' : '显示'}
            </Button>
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Text style={styles.hint}>
            Cookie 等同于账号登录凭证，请勿分享给他人。应用不会把完整 Cookie 写入日志。
          </Text>
        </>
      )}
    </Sheet>
  )
}

function TabButton({
  active,
  label,
  onPress
}: {
  active: boolean
  label: string
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.tab, active && styles.tabActive]}
    >
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: 'row',
    gap: spacing.xs,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    padding: 4
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 36,
    borderRadius: radius.pill
  },
  tabActive: { backgroundColor: colors.accentSoft },
  tabText: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
  tabTextActive: { color: colors.text, fontWeight: '800' },
  qr: { alignItems: 'center', paddingVertical: spacing.sm },
  qrWhite: {
    backgroundColor: '#fff',
    padding: spacing.md,
    borderRadius: radius.md
  },
  qrPlaceholder: {
    width: 240,
    height: 240,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background
  },
  qrPlaceholderText: { color: colors.textMuted, fontSize: 13 },
  status: { color: colors.text, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  risk: {
    color: colors.warning,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center'
  },
  hint: { color: colors.textMuted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  cookieInput: { minHeight: 110 },
  cookieActions: { flexDirection: 'row', gap: spacing.sm, justifyContent: 'center' },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18, textAlign: 'center' }
})
