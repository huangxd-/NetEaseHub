import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent
} from 'react-native'
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio'
import type { TrackRef } from '@neteasehub/shared'
import { MAX_PREVIEW_SECONDS, formatDuration, joinArtists } from '@neteasehub/shared'
import { sourceRuntime } from '../services/source-runtime'
import { colors, radius, spacing } from '../theme'
import { Cover, ProgressBar } from './Common'

interface PreviewContextValue {
  track?: TrackRef
  loading: boolean
  error?: string
  play: (track: TrackRef) => Promise<void>
  close: () => void
}

const PreviewContext = createContext<PreviewContextValue | undefined>(undefined)

export function usePreview(): PreviewContextValue {
  const value = useContext(PreviewContext)
  if (!value) throw new Error('PreviewProvider is missing')
  return value
}

export function PreviewProvider({ children }: { children: ReactNode }) {
  const player = useAudioPlayer(null, {
    updateInterval: 250,
    preferredForwardBufferDuration: 12
  })
  const status = useAudioPlayerStatus(player)
  const [track, setTrack] = useState<TrackRef>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const seekLimitRef = useRef(MAX_PREVIEW_SECONDS)
  const seekWidthRef = useRef(320)

  const play = useCallback(
    async (next: TrackRef) => {
      setTrack(next)
      setLoading(true)
      setError(undefined)
      try {
        const resolved = await sourceRuntime.resolveUrl(next, 'auto', 'preview')
        player.pause()
        player.replace({
          uri: resolved.url,
          name: next.title,
          headers: resolved.headers
        })
        seekLimitRef.current = MAX_PREVIEW_SECONDS
        player.play()
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : '试听失败')
      } finally {
        setLoading(false)
      }
    },
    [player]
  )

  useEffect(() => {
    if (!track) return
    if (status.currentTime >= MAX_PREVIEW_SECONDS || status.didJustFinish) {
      player.pause()
      void player.seekTo(0)
    }
  }, [player, status.currentTime, status.didJustFinish, track])

  const close = useCallback(() => {
    player.pause()
    void player.seekTo(0)
    setTrack(undefined)
    setError(undefined)
    setLoading(false)
  }, [player])

  const value = useMemo(
    () => ({ track, loading, error, play, close }),
    [close, error, loading, play, track]
  )

  return (
    <PreviewContext.Provider value={value}>
      {children}
      {track ? (
        <View style={styles.bar}>
          <View style={styles.row}>
            <Cover size={42} uri={track.coverUrl} />
            <View style={styles.info}>
              <Text numberOfLines={1} style={styles.title}>
                {track.title}
              </Text>
              <Text numberOfLines={1} style={styles.meta}>
                {joinArtists(track.artists)} · 试听 {formatPreviewTime(status.currentTime)}
              </Text>
            </View>
            <Pressable
              disabled={loading}
              onPress={() => {
                if (status.playing) player.pause()
                else {
                  if (status.currentTime >= MAX_PREVIEW_SECONDS - 0.25) {
                    void player.seekTo(0)
                  }
                  player.play()
                }
              }}
              style={styles.playButton}
            >
              <Text style={styles.playIcon}>
                {loading ? '…' : status.playing ? 'Ⅱ' : '▶'}
              </Text>
            </Pressable>
            <Pressable onPress={close} style={styles.closeButton}>
              <Text style={styles.closeIcon}>✕</Text>
            </Pressable>
          </View>
          <Pressable
            onLayout={event => {
              seekWidthRef.current = Math.max(1, event.nativeEvent.layout.width)
            }}
            onPress={(event: GestureResponderEvent) => {
              const width = event.nativeEvent.locationX
              const ratio = Math.max(0, Math.min(1, width / seekWidthRef.current))
              const next = Math.min(
                seekLimitRef.current - 0.1,
                ratio * (status.duration || seekLimitRef.current)
              )
              void player.seekTo(Math.max(0, next))
            }}
          >
            <ProgressBar
              progress={
                (Math.min(status.currentTime, MAX_PREVIEW_SECONDS) / MAX_PREVIEW_SECONDS) * 100
              }
            />
          </Pressable>
          <View style={styles.timeline}>
            <Text style={styles.timeText}>{formatDuration(Math.floor(status.currentTime))}</Text>
            <Text style={styles.timeText}>0:60</Text>
          </View>
          {error ? (
            <Text numberOfLines={2} style={styles.error}>
              {error}
            </Text>
          ) : null}
        </View>
      ) : null}
    </PreviewContext.Provider>
  )
}

function formatPreviewTime(seconds: number): string {
  const value = Math.max(0, Math.min(MAX_PREVIEW_SECONDS, seconds))
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(
    Math.floor(value % 60)
  ).padStart(2, '0')}`
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: spacing.sm,
    right: spacing.sm,
    bottom: 72,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceRaised,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
    gap: 6
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  info: { flex: 1 },
  title: { color: colors.text, fontWeight: '700', fontSize: 14 },
  meta: { color: colors.textMuted, fontSize: 11, marginTop: 3 },
  playButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent
  },
  playIcon: { color: '#fff', fontSize: 14, fontWeight: '800' },
  closeButton: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  closeIcon: { color: colors.textMuted, fontSize: 16 },
  timeline: { flexDirection: 'row', justifyContent: 'space-between' },
  timeText: { color: colors.textMuted, fontSize: 10, fontVariant: ['tabular-nums'] },
  error: { color: colors.danger, fontSize: 11, lineHeight: 16 }
})
