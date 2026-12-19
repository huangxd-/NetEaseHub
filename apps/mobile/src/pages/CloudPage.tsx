import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View
} from 'react-native'
import type { CloudSong, MatchCandidate } from '@neteasehub/shared'
import { diceCoefficient, formatDuration } from '@neteasehub/shared'
import {
  deleteCloudSongs,
  getCloudPage,
  matchCloudSong,
  searchCatalog,
  unmatchCloudSong
} from '../services/netease'
import { useMobileStore } from '../store'
import { colors, spacing } from '../theme'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Sheet,
  TextField
} from '../components/Common'

export function CloudPage() {
  const songs = useMobileStore(state => state.cloudSongs)
  const total = useMobileStore(state => state.cloudTotal)
  const setCloud = useMobileStore(state => state.setCloud)
  const auth = useMobileStore(state => state.auth)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [selected, setSelected] = useState<number[]>([])
  const [filter, setFilter] = useState('')
  const [matchSong, setMatchSong] = useState<CloudSong>()

  const load = useCallback(
    async (offset = 0, append = false) => {
      if (!auth.loggedIn) return
      if (offset === 0) setLoading(true)
      else setLoadingMore(true)
      try {
        const page = await getCloudPage(offset, 200)
        const next = append ? [...songs, ...page.list] : page.list
        const unique = Array.from(new Map(next.map(song => [song.cloudId, song])).values())
        setCloud(unique, page.total)
      } catch (error) {
        Alert.alert('云盘加载失败', error instanceof Error ? error.message : '未知错误')
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [auth.loggedIn, setCloud, songs]
  )

  useEffect(() => {
    if (auth.loggedIn) void load(0)
    // Refresh on first mount/login only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.loggedIn])

  const filtered = useMemo(() => {
    const keyword = filter.trim().toLowerCase()
    if (!keyword) return songs
    return songs.filter(song =>
      `${song.title} ${song.artist} ${song.album} ${song.fileName}`
        .toLowerCase()
        .includes(keyword)
    )
  }, [filter, songs])

  const toggle = (cloudId: number) => {
    setSelected(current =>
      current.includes(cloudId)
        ? current.filter(id => id !== cloudId)
        : [...current, cloudId]
    )
  }

  const removeSelected = () => {
    if (!selected.length) return
    Alert.alert('删除云盘歌曲', `确定删除选中的 ${selected.length} 个文件？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: async () => {
          setLoading(true)
          try {
            const result = await deleteCloudSongs(selected)
            if (result.failed.length) {
              setSelected(result.failed)
              Alert.alert(
                '部分删除失败',
                `成功 ${result.deleted.length} 首，失败 ${result.failed.length} 首。失败项已保留选中。`
              )
            } else {
              setSelected([])
              Alert.alert('已删除', `成功删除 ${result.deleted.length} 首歌曲`)
            }
            await load(0)
          } catch (error) {
            Alert.alert('删除失败', error instanceof Error ? error.message : '未知错误')
          } finally {
            setLoading(false)
          }
        }
      }
    ])
  }

  if (!auth.loggedIn) {
    return (
      <EmptyState
        message="请先在设置页扫码登录网易云音乐，云盘列表和匹配功能登录后可用。"
        title="尚未登录网易云音乐"
      />
    )
  }

  return (
    <View style={styles.page}>
      <FlatList
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={colors.accent} style={{ marginTop: 60 }} />
          ) : (
            <EmptyState message="上传完成后，歌曲会出现在这里。" title="云盘还是空的" />
          )
        }
        ListFooterComponent={
          songs.length < total ? (
            <Button
              loading={loadingMore}
              onPress={() => void load(songs.length, true)}
              variant="secondary"
            >
              加载更多
            </Button>
          ) : undefined
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.heading}>我的音乐云盘</Text>
            <Text style={styles.subheading}>
              {total || songs.length} 首 · 已匹配 {songs.filter(song => song.matchedSongId).length} 首
            </Text>
            <TextField
              onChangeText={setFilter}
              placeholder="筛选标题、歌手或文件名"
              value={filter}
            />
            <View style={styles.actions}>
              <Button onPress={() => void load(0)} variant="secondary">
                刷新
              </Button>
              <Button disabled={!selected.length} onPress={removeSelected} variant="danger">
                删除所选 {selected.length ? `(${selected.length})` : ''}
              </Button>
              <Button
                disabled={!selected.length}
                onPress={() => setSelected([])}
                variant="ghost"
              >
                清空选择
              </Button>
            </View>
            {selected.length ? (
              <View style={styles.selectionBar}>
                <Badge tone="accent">已选择 {selected.length} 首</Badge>
                <Text style={styles.selectionHint}>点击歌曲可取消选择</Text>
              </View>
            ) : null}
          </View>
        }
        contentContainerStyle={styles.content}
        data={filtered}
        keyExtractor={item => String(item.cloudId)}
        onRefresh={() => void load(0)}
        refreshing={loading}
        renderItem={({ item }) => (
          <CloudRow
            onMatch={() => setMatchSong(item)}
            onSelect={() => toggle(item.cloudId)}
            selected={selected.includes(item.cloudId)}
            song={item}
          />
        )}
        showsVerticalScrollIndicator={false}
      />
      <MatchSheet
        onClose={() => setMatchSong(undefined)}
        onMatched={async () => {
          setMatchSong(undefined)
          await load(0)
        }}
        song={matchSong}
      />
    </View>
  )
}

function CloudRow({
  song,
  selected,
  onSelect,
  onMatch
}: {
  song: CloudSong
  selected: boolean
  onSelect: () => void
  onMatch: () => void
}) {
  return (
    <Pressable onPress={onSelect}>
      <Card style={[styles.songCard, selected && styles.songCardSelected]}>
        <View style={[styles.check, selected && styles.checkSelected]}>
          {selected ? <Text style={styles.checkMark}>✓</Text> : null}
        </View>
        <View style={styles.songInfo}>
          <Text numberOfLines={1} style={styles.songTitle}>
            {song.title}
          </Text>
          <Text numberOfLines={1} style={styles.songMeta}>
            {song.artist} · {song.album || '未知专辑'}
          </Text>
          <Text numberOfLines={1} style={styles.fileName}>
            {song.fileName}
          </Text>
          <View style={styles.badges}>
            <Badge tone={song.matchedSongId ? 'success' : 'warning'}>
              {song.matchedSongId ? `已匹配 #${song.matchedSongId}` : '未匹配'}
            </Badge>
            <Badge>{formatDuration(song.durationSec)}</Badge>
            <Badge>{formatBytes(song.size)}</Badge>
          </View>
        </View>
        <Button onPress={onMatch} variant="secondary" style={styles.matchButton}>
          匹配
        </Button>
      </Card>
    </Pressable>
  )
}

function MatchSheet({
  song,
  onClose,
  onMatched
}: {
  song?: CloudSong
  onClose: () => void
  onMatched: () => Promise<void>
}) {
  const [query, setQuery] = useState('')
  const [candidates, setCandidates] = useState<MatchCandidate[]>([])
  const [selected, setSelected] = useState<number>()
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!song) return
    setQuery(`${song.title} ${song.artist}`)
    setCandidates([])
    setSelected(undefined)
  }, [song])

  const search = async () => {
    if (!query.trim()) return
    setLoading(true)
    try {
      const list = await searchCatalog(query.trim(), 20)
      setCandidates(
        list
          .map(candidate => ({
            ...candidate,
            score: Math.round(
              (diceCoefficient(song?.title ?? '', candidate.title) * 0.58 +
                diceCoefficient(song?.artist ?? '', candidate.artist) * 0.27 +
                (song?.durationSec && candidate.durationSec
                  ? Math.max(0, 1 - Math.abs(song.durationSec - candidate.durationSec) / 12) * 0.15
                  : 0)) *
                100
            )
          }))
          .sort((left, right) => right.score - left.score)
      )
    } catch (error) {
      Alert.alert('匹配搜索失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (song) void search()
    // Search only when the selected cloud song changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song])

  const bind = async () => {
    if (!song || !selected) return
    setLoading(true)
    try {
      await matchCloudSong(song.cloudId, selected)
      Alert.alert('匹配成功', '网易云曲目信息、封面与音质标识会在刷新后恢复。')
      await onMatched()
    } catch (error) {
      Alert.alert('云盘匹配失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setLoading(false)
    }
  }

  const unbind = async () => {
    if (!song) return
    setLoading(true)
    try {
      await unmatchCloudSong(song.cloudId)
      await onMatched()
    } catch (error) {
      Alert.alert('取消匹配失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Sheet
      footer={
        <>
          <Button
            disabled={!song?.matchedSongId}
            onPress={() => void unbind()}
            style={{ flex: 1 }}
            variant="secondary"
          >
            取消匹配
          </Button>
          <Button
            disabled={!selected}
            loading={loading}
            onPress={() => void bind()}
            style={{ flex: 1.4 }}
          >
            绑定所选曲目
          </Button>
        </>
      }
      onClose={onClose}
      title="匹配网易云曲目"
      visible={Boolean(song)}
    >
      {song ? (
        <>
          <Card style={styles.matchTarget}>
            <Text style={styles.songTitle}>{song.title}</Text>
            <Text style={styles.songMeta}>
              {song.artist} · {song.album || '未知专辑'} · {formatDuration(song.durationSec)}
            </Text>
            <Badge tone={song.matchedSongId ? 'success' : 'warning'}>
              {song.matchedSongId ? `当前匹配 #${song.matchedSongId}` : '当前未匹配'}
            </Badge>
          </Card>
          <View style={styles.searchRow}>
            <TextField onChangeText={setQuery} style={{ flex: 1 }} value={query} />
            <Button loading={loading} onPress={() => void search()}>
              搜索
            </Button>
          </View>
          {candidates.map(candidate => (
            <Pressable key={candidate.songId} onPress={() => setSelected(candidate.songId)}>
              <Card
                style={[
                  styles.candidate,
                  selected === candidate.songId && styles.candidateSelected
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={styles.candidateTitle}>
                    {candidate.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.candidateMeta}>
                    {candidate.artist} · {candidate.album} · {formatDuration(candidate.durationSec)}
                  </Text>
                </View>
                <Badge tone={candidate.score >= 80 ? 'success' : 'warning'}>
                  {candidate.score}%
                </Badge>
              </Card>
            </Pressable>
          ))}
        </>
      ) : null}
    </Sheet>
  )
}

function formatBytes(bytes: number): string {
  if (!bytes) return '--'
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.round(bytes / 1024)} KB`
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: 170, gap: spacing.sm },
  header: { gap: spacing.sm, marginBottom: spacing.sm },
  heading: { color: colors.text, fontSize: 28, fontWeight: '800' },
  subheading: { color: colors.textMuted, fontSize: 12 },
  actions: { flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' },
  selectionBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  selectionHint: { color: colors.textMuted, fontSize: 11 },
  songCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  songCardSelected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  check: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center'
  },
  checkSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
  checkMark: { color: '#fff', fontSize: 12, fontWeight: '800' },
  songInfo: { flex: 1, gap: 3 },
  songTitle: { color: colors.text, fontWeight: '700', fontSize: 14 },
  songMeta: { color: colors.textMuted, fontSize: 11 },
  fileName: { color: colors.textMuted, fontSize: 10 },
  badges: { flexDirection: 'row', gap: 4, flexWrap: 'wrap', marginTop: 2 },
  matchButton: { minHeight: 32, paddingHorizontal: 10 },
  matchTarget: { gap: 5 },
  searchRow: { flexDirection: 'row', gap: spacing.sm },
  candidate: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  candidateSelected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  candidateTitle: { color: colors.text, fontWeight: '700', fontSize: 13 },
  candidateMeta: { color: colors.textMuted, fontSize: 11, marginTop: 3 }
})
