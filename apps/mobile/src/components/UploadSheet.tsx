import { useEffect, useMemo, useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'
import type { EditableMetadata, TrackRef } from '@neteasehub/shared'
import { joinArtists, splitArtists } from '@neteasehub/shared'
import { uploadManager } from '../services/upload-manager'
import { colors, spacing } from '../theme'
import { Button, Sheet, TextField, ToggleRow } from './Common'

export function UploadSheet({
  tracks,
  visible,
  onClose
}: {
  tracks: TrackRef[]
  visible: boolean
  onClose: () => void
}) {
  const first = tracks[0]
  const batch = tracks.length > 1
  const [title, setTitle] = useState('')
  const [artists, setArtists] = useState('')
  const [album, setAlbum] = useState('')
  const [albumArtist, setAlbumArtist] = useState('')
  const [trackNo, setTrackNo] = useState('')
  const [discNo, setDiscNo] = useState('')
  const [year, setYear] = useState('')
  const [genre, setGenre] = useState('')
  const [lyrics, setLyrics] = useState('')
  const [writeCover, setWriteCover] = useState(true)
  const [writeLyrics, setWriteLyrics] = useState(true)
  const [allowDuplicate, setAllowDuplicate] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!visible || !first) return
    setTitle(first.title)
    setArtists(joinArtists(first.artists))
    setAlbum(first.album ?? '')
    setAlbumArtist(first.artists[0] ?? '')
    setTrackNo('')
    setDiscNo('')
    setYear('')
    setGenre('')
    setLyrics('')
    setWriteCover(true)
    setWriteLyrics(true)
    setAllowDuplicate(false)
  }, [first, visible])

  const metadata = useMemo<Partial<EditableMetadata>>(
    () => ({
      title: title.trim() || first?.title || '未命名歌曲',
      artists: splitArtists(artists).length
        ? splitArtists(artists)
        : first?.artists?.length
          ? first.artists
          : ['未知歌手'],
      album: album.trim(),
      albumArtist: albumArtist.trim(),
      trackNo: parsePositive(trackNo),
      discNo: parsePositive(discNo),
      year: year.trim() || undefined,
      genre: genre.trim() || undefined,
      lyrics: lyrics.trim() || undefined
    }),
    [album, albumArtist, artists, discNo, first, genre, lyrics, title, trackNo, year]
  )

  const submit = async () => {
    if (!tracks.length) return
    if (batch) {
      Alert.alert(
        '批量上传',
        `将把 ${tracks.length} 首歌曲加入上传队列，标签使用各自原始信息。是否继续？`,
        [
          { text: '取消', style: 'cancel' },
          { text: '开始上传', onPress: () => void enqueue() }
        ]
      )
    } else {
      await enqueue()
    }
  }

  const enqueue = async () => {
    setSubmitting(true)
    try {
      await uploadManager.enqueue(tracks, {
        metadata: batch ? undefined : metadata,
        writeCover,
        writeLyrics,
        allowDuplicate
      })
      Alert.alert('已加入队列', `${tracks.length} 首歌曲已加入上传任务`)
      onClose()
    } catch (error) {
      Alert.alert('入队失败', error instanceof Error ? error.message : '未知错误')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Sheet
      onClose={onClose}
      title={batch ? `上传 ${tracks.length} 首歌曲` : '试听并编辑后上传'}
      visible={visible}
      footer={
        <>
          <Button onPress={onClose} style={{ flex: 1 }} variant="secondary">
            取消
          </Button>
          <Button loading={submitting} onPress={() => void submit()} style={{ flex: 2 }}>
            加入上传队列
          </Button>
        </>
      }
    >
      {!batch && first ? (
        <>
          <Text style={styles.caption}>文件将使用下面编辑后的信息写入标签。</Text>
          <Field label="标题" value={title} onChangeText={setTitle} />
          <Field label="歌手（支持多歌手）" value={artists} onChangeText={setArtists} />
          <Field label="专辑" value={album} onChangeText={setAlbum} />
          <View style={styles.twoColumns}>
            <Field label="专辑艺术家" value={albumArtist} onChangeText={setAlbumArtist} style={{ flex: 1 }} />
            <Field label="年份" value={year} onChangeText={setYear} style={{ width: 90 }} />
          </View>
          <View style={styles.twoColumns}>
            <Field label="音轨号" value={trackNo} onChangeText={setTrackNo} style={{ flex: 1 }} />
            <Field label="碟号" value={discNo} onChangeText={setDiscNo} style={{ flex: 1 }} />
            <Field label="流派" value={genre} onChangeText={setGenre} style={{ flex: 1.4 }} />
          </View>
          <Field
            label="手动歌词（可粘贴 LRC，留空则自动获取）"
            multiline
            value={lyrics}
            onChangeText={setLyrics}
          />
        </>
      ) : (
        <Text style={styles.caption}>
          批量上传会逐首自动获取封面和同步歌词，并沿用每首歌曲的来源信息。
        </Text>
      )}
      <View style={styles.options}>
        <ToggleRow
          description="使用来源封面、音源脚本或自定义封面接口"
          label="写入封面"
          onValueChange={setWriteCover}
          value={writeCover}
        />
        <ToggleRow
          description="仅接受带时间轴的逐行同步 LRC"
          label="写入同步歌词"
          onValueChange={setWriteLyrics}
          value={writeLyrics}
        />
        <ToggleRow
          description="关闭后会跳过云盘 MD5 查重"
          label="允许重复上传"
          onValueChange={setAllowDuplicate}
          value={allowDuplicate}
        />
      </View>
    </Sheet>
  )
}

function Field({
  label,
  value,
  onChangeText,
  multiline,
  style
}: {
  label: string
  value: string
  onChangeText: (value: string) => void
  multiline?: boolean
  style?: { flex?: number; width?: number }
}) {
  return (
    <View style={style}>
      <Text style={styles.label}>{label}</Text>
      <TextField
        multiline={multiline}
        onChangeText={onChangeText}
        placeholder={label}
        value={value}
      />
    </View>
  )
}

function parsePositive(value: string): number | undefined {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.round(number) : undefined
}

const styles = StyleSheet.create({
  caption: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  label: { color: colors.textMuted, fontSize: 11, fontWeight: '600', marginBottom: 5 },
  twoColumns: { flexDirection: 'row', gap: spacing.sm },
  options: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing.sm
  }
})
