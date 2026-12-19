import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef
} from 'react'
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native'
import type {
  CatalogInfo,
  ProviderArtistTracksResult,
  ProviderEntitySearchResult,
  ProviderId,
  ProviderSearchResult,
  SearchEntityKind,
  SearchKind,
  TrackRef
} from '@neteasehub/shared'
import {
  PROVIDERS,
  formatDuration,
  joinArtists,
  parseCatalogLink
} from '@neteasehub/shared'
import { getArtistTracks, resolveCatalog, searchMusicEntities, searchTracks } from '../services/search'
import { colors, radius, spacing } from '../theme'
import {
  Badge,
  Button,
  Card,
  Cover,
  EmptyState,
  SectionTitle,
  TextField
} from '../components/Common'
import { usePreview } from '../components/PreviewPlayer'
import { UploadSheet } from '../components/UploadSheet'

const SEARCH_KINDS: Array<{ id: SearchKind; label: string; hint: string }> = [
  { id: 'song', label: '歌曲', hint: '搜索歌曲、歌手或专辑' },
  { id: 'album', label: '专辑', hint: '搜索专辑名称' },
  { id: 'playlist', label: '歌单', hint: '搜索公开歌单' },
  { id: 'artist', label: '歌手', hint: '搜索歌手' }
]

type ProviderFilter = ProviderId | 'all'
type DetailView =
  | { type: 'catalog'; catalog: CatalogInfo; loading?: boolean }
  | { type: 'artist'; artistId: string; name: string; provider: ProviderId; result?: ProviderArtistTracksResult }

export function SearchPage() {
  const [entryMode, setEntryMode] = useState<'online' | 'link'>('online')
  const [kind, setKind] = useState<SearchKind>('song')
  const [provider, setProvider] = useState<ProviderFilter>('all')
  const [query, setQuery] = useState('')
  const [link, setLink] = useState('')
  const [trackResults, setTrackResults] = useState<ProviderSearchResult[]>([])
  const [entityResults, setEntityResults] = useState<ProviderEntitySearchResult[]>([])
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [linkLoading, setLinkLoading] = useState(false)
  const [detail, setDetail] = useState<DetailView>()
  const [uploadTracks, setUploadTracks] = useState<TrackRef[]>([])
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null)
  const preview = usePreview()

  const runSearch = useCallback(
    async (nextPage = 1, append = false) => {
      const text = query.trim()
      if (!text) {
        Alert.alert('请输入关键词', '输入歌曲、专辑、歌单或歌手名称后再搜索。')
        return
      }
      setLoading(true)
      try {
        if (kind === 'song') {
          const results = await searchTracks(text, provider, nextPage, 30)
          setTrackResults(current => mergeTrackPages(current, results, append))
          setEntityResults([])
        } else {
          const results = await searchMusicEntities(
            text,
            provider,
            kind as SearchEntityKind,
            nextPage,
            20
          )
          setEntityResults(current => mergeEntityPages(current, results, append))
          setTrackResults([])
        }
        setPage(nextPage)
      } catch (error) {
        Alert.alert('搜索失败', error instanceof Error ? error.message : '未知错误')
      } finally {
        setLoading(false)
      }
    },
    [kind, provider, query]
  )

  useEffect(() => {
    if (!query.trim()) return
    void runSearch(1, false)
    // Only rerun when type or provider changes after a query already exists.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, provider])

  const openEntity = async (
    entityProvider: ProviderId,
    entityKind: 'album' | 'playlist',
    id: string
  ) => {
    scrollRef.current?.scrollTo({ y: 0, animated: false })
    const placeholder: CatalogInfo = {
      kind: entityKind,
      provider: entityProvider,
      id,
      name: '正在加载…',
      total: 0,
      tracks: []
    }
    setDetail({ type: 'catalog', catalog: placeholder, loading: true })
    try {
      const catalog = await resolveCatalog(entityProvider, entityKind, id)
      setDetail({ type: 'catalog', catalog })
    } catch (error) {
      setDetail(undefined)
      Alert.alert('加载曲目失败', error instanceof Error ? error.message : '未知错误')
    }
  }

  const openArtist = async (artistProvider: ProviderId, artistId: string, name: string) => {
    scrollRef.current?.scrollTo({ y: 0, animated: false })
    setDetail({
      type: 'artist',
      artistId,
      name,
      provider: artistProvider
    })
    try {
      const result = await getArtistTracks(artistProvider, artistId, 1, 50)
      setDetail(current =>
        current?.type === 'artist' && current.artistId === artistId
          ? { ...current, result }
          : current
      )
    } catch (error) {
      Alert.alert('加载歌手歌曲失败', error instanceof Error ? error.message : '未知错误')
    }
  }

  const parseLink = async () => {
    const parsed = parseCatalogLink(link)
    if (!parsed) {
      Alert.alert('无法识别链接', '请粘贴网易云、QQ 音乐、酷我、酷狗或咪咕的公开专辑/歌单链接。')
      return
    }
    setLinkLoading(true)
    try {
      await openEntity(parsed.provider, parsed.kind, parsed.id)
    } finally {
      setLinkLoading(false)
    }
  }

  if (detail?.type === 'catalog') {
    return (
      <>
        <CatalogView
          catalog={detail.catalog}
          loading={detail.loading}
          onBack={() => setDetail(undefined)}
          onPreview={track => void preview.play(track)}
          onUpload={tracks => setUploadTracks(tracks)}
        />
        <UploadSheet
          onClose={() => setUploadTracks([])}
          tracks={uploadTracks}
          visible={uploadTracks.length > 0}
        />
      </>
    )
  }

  if (detail?.type === 'artist') {
    return (
      <>
        <ArtistView
          detail={detail}
          onBack={() => setDetail(undefined)}
          onLoadMore={async () => {
            const current = detail.result
            const nextPage = (current?.page ?? 0) + 1
            try {
              const next = await getArtistTracks(detail.provider, detail.artistId, nextPage, 50)
              setDetail(value =>
                value?.type === 'artist' && value.artistId === detail.artistId
                  ? {
                      ...value,
                      result: {
                        ...next,
                        list: [...(current?.list ?? []), ...next.list]
                      }
                    }
                  : value
              )
            } catch (error) {
              Alert.alert('加载更多失败', error instanceof Error ? error.message : '未知错误')
            }
          }}
          onPreview={track => void preview.play(track)}
          onUpload={tracks => setUploadTracks(tracks)}
        />
        <UploadSheet
          onClose={() => setUploadTracks([])}
          tracks={uploadTracks}
          visible={uploadTracks.length > 0}
        />
      </>
    )
  }

  return (
    <View style={styles.page}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>NETEASEHUB MOBILE</Text>
          <Text style={styles.heading}>找到正确的版本，再上传。</Text>
          <Text style={styles.heroText}>
            五平台检索、60 秒试听、同步歌词与封面补全，一键发送到网易云音乐网盘。
          </Text>
        </View>

        <View style={styles.modeTabs}>
          <ModeTab active={entryMode === 'online'} label="在线搜索" onPress={() => setEntryMode('online')} />
          <ModeTab active={entryMode === 'link'} label="链接解析" onPress={() => setEntryMode('link')} />
        </View>

        {entryMode === 'online' ? (
          <>
            <View style={styles.kindTabs}>
              {SEARCH_KINDS.map(item => (
                <ModeTab
                  active={kind === item.id}
                  key={item.id}
                  label={item.label}
                  onPress={() => setKind(item.id)}
                  small
                />
              ))}
            </View>
            <View style={styles.searchRow}>
              <TextField
                autoCapitalize="none"
                onChangeText={setQuery}
                placeholder={SEARCH_KINDS.find(item => item.id === kind)?.hint}
                style={{ flex: 1 }}
                value={query}
              />
              <Button loading={loading} onPress={() => void runSearch(1, false)} style={styles.searchButton}>
                搜索
              </Button>
            </View>
            <ScrollView
              contentContainerStyle={styles.providerRow}
              horizontal
              showsHorizontalScrollIndicator={false}
            >
              <ProviderChip active={provider === 'all'} label="全部平台" onPress={() => setProvider('all')} />
              {PROVIDERS.map(item => (
                <ProviderChip
                  active={provider === item.id}
                  color={item.color}
                  key={item.id}
                  label={item.shortName}
                  onPress={() => setProvider(item.id)}
                />
              ))}
            </ScrollView>
          </>
        ) : (
          <Card style={styles.linkCard}>
            <TextField
              autoCapitalize="none"
              onChangeText={setLink}
              placeholder="粘贴公开专辑或歌单链接"
              value={link}
            />
            <Button loading={linkLoading} onPress={() => void parseLink()}>
              解析并查看曲目
            </Button>
            <Text style={styles.linkHint}>
              支持网易云、QQ 音乐、酷我、酷狗、咪咕的公开链接。私密歌单与需要登录的第三方歌单暂不支持。
            </Text>
          </Card>
        )}

        {kind === 'song'
          ? trackResults.map(result => (
              <TrackSection
                key={result.provider}
                result={result}
                onLoadMore={() => void runSearch(page + 1, true)}
                onPreview={track => void preview.play(track)}
                onUpload={track => setUploadTracks([track])}
              />
            ))
          : entityResults.map(result => (
              <EntitySection
                key={`${result.provider}:${result.kind}`}
                onLoadMore={() => void runSearch(page + 1, true)}
                onOpen={(id, entityKind) => void openEntity(result.provider, entityKind, id)}
                onOpenArtist={(id, name) => void openArtist(result.provider, id, name)}
                result={result}
              />
            ))}

        {!loading &&
        kind === 'song' &&
        trackResults.length === 0 &&
        query.trim() &&
        !trackResults.length ? (
          <EmptyState message="试试更精确的歌曲名、歌手名或平台筛选。" title="没有搜索结果" />
        ) : null}
      </ScrollView>
      <UploadSheet
        onClose={() => setUploadTracks([])}
        tracks={uploadTracks}
        visible={uploadTracks.length > 0}
      />
    </View>
  )
}

function ModeTab({
  active,
  label,
  onPress,
  small
}: {
  active: boolean
  label: string
  onPress: () => void
  small?: boolean
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.modeTab,
        small && styles.modeTabSmall,
        active && styles.modeTabActive
      ]}
    >
      <Text style={[styles.modeTabText, active && styles.modeTabTextActive]}>{label}</Text>
    </Pressable>
  )
}

function ProviderChip({
  active,
  label,
  color,
  onPress
}: {
  active: boolean
  label: string
  color?: string
  onPress: () => void
}) {
  return (
    <Pressable onPress={onPress} style={[styles.providerChip, active && styles.providerChipActive]}>
      {color ? <View style={[styles.providerDot, { backgroundColor: color }]} /> : null}
      <Text style={[styles.providerChipText, active && styles.providerChipTextActive]}>{label}</Text>
    </Pressable>
  )
}

function TrackSection({
  result,
  onLoadMore,
  onPreview,
  onUpload
}: {
  result: ProviderSearchResult
  onLoadMore: () => void
  onPreview: (track: TrackRef) => void
  onUpload: (track: TrackRef) => void
}) {
  return (
    <View style={styles.section}>
      <SectionTitle
        right={
          result.hasMore ? (
            <Button onPress={onLoadMore} variant="secondary" style={styles.loadMore}>
              加载更多
            </Button>
          ) : undefined
        }
        subtitle={`${result.total || result.list.length} 个结果`}
        title={PROVIDERS.find(item => item.id === result.provider)?.name ?? result.provider}
      />
      {result.error ? <ErrorBanner message={result.error} /> : null}
      {result.list.map(track => (
        <TrackRow
          key={track.key}
          onPreview={() => onPreview(track)}
          onUpload={() => onUpload(track)}
          track={track}
        />
      ))}
    </View>
  )
}

function TrackRow({
  track,
  onPreview,
  onUpload
}: {
  track: TrackRef
  onPreview: () => void
  onUpload: () => void
}) {
  return (
    <Card style={styles.trackRow}>
      <Cover size={50} uri={track.coverUrl} />
      <View style={styles.trackInfo}>
        <Text numberOfLines={1} style={styles.trackTitle}>
          {track.title}
        </Text>
        <Text numberOfLines={1} style={styles.trackMeta}>
          {joinArtists(track.artists)} · {track.album || '未知专辑'} · {formatDuration(track.durationSec)}
        </Text>
        <View style={styles.badges}>
          {track.availableQualities?.slice(0, 3).map(quality => (
            <Badge key={quality}>{quality === 'flac24bit' ? 'Hi-Res' : quality}</Badge>
          ))}
        </View>
      </View>
      <View style={styles.trackActions}>
        <Button onPress={onPreview} style={styles.iconButton} variant="secondary">
          ▶
        </Button>
        <Button onPress={onUpload} style={styles.iconButton}>
          ↑
        </Button>
      </View>
    </Card>
  )
}

function EntitySection({
  result,
  onOpen,
  onOpenArtist,
  onLoadMore
}: {
  result: ProviderEntitySearchResult
  onOpen: (id: string, kind: 'album' | 'playlist') => void
  onOpenArtist: (id: string, name: string) => void
  onLoadMore: () => void
}) {
  return (
    <View style={styles.section}>
      <SectionTitle
        right={
          result.hasMore ? (
            <Button onPress={onLoadMore} variant="secondary" style={styles.loadMore}>
              加载更多
            </Button>
          ) : undefined
        }
        subtitle={`${result.total || result.list.length} 个结果`}
        title={PROVIDERS.find(item => item.id === result.provider)?.name ?? result.provider}
      />
      {result.error ? <ErrorBanner message={result.error} /> : null}
      <View style={styles.entityGrid}>
        {result.list.map(entity => (
          <Card
            key={entity.key}
            onPress={() =>
              entity.kind === 'artist'
                ? onOpenArtist(entity.id, entity.name)
                : onOpen(entity.id, entity.kind)
            }
            style={styles.entityCard}
          >
            <Cover size={84} style={styles.entityCover} uri={entity.coverUrl} />
            <Text numberOfLines={2} style={styles.entityName}>
              {entity.name}
            </Text>
            <Text numberOfLines={1} style={styles.entityAuthor}>
              {entity.author || entity.subtitle || '未知作者'}
            </Text>
            <View style={styles.entityFooter}>
              <Badge>
                {entity.kind === 'album'
                  ? `${entity.trackCount ?? 0} 首`
                  : entity.kind === 'playlist'
                    ? `${entity.trackCount ?? 0} 首`
                    : `${entity.songCount ?? 0} 首`}
              </Badge>
              <Text style={styles.entityAction}>
                {entity.kind === 'artist' ? '查看歌曲' : '查看曲目'}
              </Text>
            </View>
          </Card>
        ))}
      </View>
    </View>
  )
}

function CatalogView({
  catalog,
  loading,
  onBack,
  onPreview,
  onUpload
}: {
  catalog: CatalogInfo
  loading?: boolean
  onBack: () => void
  onPreview: (track: TrackRef) => void
  onUpload: (tracks: TrackRef[]) => void
}) {
  return (
    <ScrollView contentContainerStyle={styles.detailContent} showsVerticalScrollIndicator={false}>
      <DetailHeader
        coverUrl={catalog.coverUrl}
        subtitle={`${catalog.author || '未知作者'} · ${catalog.total || catalog.tracks.length} 首`}
        title={catalog.name}
        onBack={onBack}
      />
      {loading ? <ActivityIndicator color={colors.accent} /> : null}
      {catalog.description ? (
        <Text style={styles.description}>{catalog.description}</Text>
      ) : null}
      <Button disabled={!catalog.tracks.length} onPress={() => onUpload(catalog.tracks)}>
        一键上传全部
      </Button>
      <View style={styles.detailList}>
        {catalog.tracks.map(track => (
          <TrackRow
            key={track.key}
            onPreview={() => onPreview(track)}
            onUpload={() => onUpload([track])}
            track={track}
          />
        ))}
      </View>
    </ScrollView>
  )
}

function ArtistView({
  detail,
  onBack,
  onLoadMore,
  onPreview,
  onUpload
}: {
  detail: Extract<DetailView, { type: 'artist' }>
  onBack: () => void
  onLoadMore: () => void
  onPreview: (track: TrackRef) => void
  onUpload: (tracks: TrackRef[]) => void
}) {
  const result = detail.result
  return (
    <ScrollView contentContainerStyle={styles.detailContent} showsVerticalScrollIndicator={false}>
      <DetailHeader
        subtitle={`${PROVIDERS.find(item => item.id === detail.provider)?.name} · 精确歌手 ID`}
        title={detail.name}
        onBack={onBack}
      />
      {!result ? <ActivityIndicator color={colors.accent} /> : null}
      {result?.list.length ? (
        <Button onPress={() => onUpload(result.list)}>一键上传该歌手当前列表</Button>
      ) : null}
      <View style={styles.detailList}>
        {result?.list.map(track => (
          <TrackRow
            key={track.key}
            onPreview={() => onPreview(track)}
            onUpload={() => onUpload([track])}
            track={track}
          />
        ))}
      </View>
      {result?.hasMore ? (
        <Button onPress={onLoadMore} variant="secondary">
          加载更多歌曲
        </Button>
      ) : null}
    </ScrollView>
  )
}

function DetailHeader({
  title,
  subtitle,
  coverUrl,
  onBack
}: {
  title: string
  subtitle: string
  coverUrl?: string
  onBack: () => void
}) {
  return (
    <View>
      <Button onPress={onBack} variant="ghost" style={styles.backButton}>
        ← 返回搜索结果
      </Button>
      <View style={styles.detailHeader}>
        <Cover size={104} uri={coverUrl} />
        <View style={{ flex: 1 }}>
          <Text style={styles.detailTitle}>{title}</Text>
          <Text style={styles.detailSubtitle}>{subtitle}</Text>
        </View>
      </View>
    </View>
  )
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <View style={styles.errorBanner}>
      <Text style={styles.errorText}>{message}</Text>
    </View>
  )
}

function mergeTrackPages(
  current: ProviderSearchResult[],
  incoming: ProviderSearchResult[],
  append: boolean
): ProviderSearchResult[] {
  if (!append) return incoming
  return incoming.map(result => {
    const previous = current.find(item => item.provider === result.provider)
    return previous
      ? { ...result, list: [...previous.list, ...result.list] }
      : result
  })
}

function mergeEntityPages(
  current: ProviderEntitySearchResult[],
  incoming: ProviderEntitySearchResult[],
  append: boolean
): ProviderEntitySearchResult[] {
  if (!append) return incoming
  return incoming.map(result => {
    const previous = current.find(item => item.provider === result.provider)
    return previous
      ? { ...result, list: [...previous.list, ...result.list] }
      : result
  })
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: 170, gap: spacing.md },
  hero: { paddingVertical: spacing.sm, gap: spacing.xs },
  eyebrow: { color: colors.accent, fontSize: 10, letterSpacing: 1.7, fontWeight: '800' },
  heading: { color: colors.text, fontSize: 28, lineHeight: 35, fontWeight: '800', maxWidth: 330 },
  heroText: { color: colors.textMuted, fontSize: 13, lineHeight: 20, maxWidth: 350 },
  modeTabs: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface
  },
  modeTab: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: radius.pill },
  modeTabSmall: { flex: 0, paddingHorizontal: 14, paddingVertical: 7 },
  modeTabActive: { backgroundColor: colors.accentSoft },
  modeTabText: { color: colors.textMuted, fontSize: 13, fontWeight: '700' },
  modeTabTextActive: { color: colors.text },
  kindTabs: {
    flexDirection: 'row',
    gap: 5,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 4
  },
  searchRow: { flexDirection: 'row', gap: spacing.sm },
  searchButton: { minWidth: 74 },
  providerRow: { gap: spacing.xs, paddingVertical: 2, paddingRight: spacing.lg },
  providerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    backgroundColor: colors.surface
  },
  providerChipActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  providerDot: { width: 6, height: 6, borderRadius: 3 },
  providerChipText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  providerChipTextActive: { color: colors.text },
  linkCard: { gap: spacing.md },
  linkHint: { color: colors.textMuted, fontSize: 11, lineHeight: 17 },
  section: { gap: spacing.sm, marginTop: spacing.sm },
  loadMore: { minHeight: 32, paddingHorizontal: 12 },
  trackRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  trackInfo: { flex: 1, gap: 3 },
  trackTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  trackMeta: { color: colors.textMuted, fontSize: 11 },
  badges: { flexDirection: 'row', gap: 4, flexWrap: 'wrap' },
  trackActions: { alignItems: 'center', gap: 6 },
  iconButton: { minWidth: 36, minHeight: 34, paddingHorizontal: 8 },
  entityGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  entityCard: { width: '48.5%', gap: 5, padding: spacing.sm },
  entityCover: { width: '100%', height: 132, borderRadius: 12, marginBottom: 3 },
  entityName: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '700', minHeight: 36 },
  entityAuthor: { color: colors.textMuted, fontSize: 11 },
  entityFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 3
  },
  entityAction: { color: colors.accent, fontSize: 10, fontWeight: '700' },
  errorBanner: {
    padding: 9,
    borderRadius: 10,
    backgroundColor: '#3d1b20',
    borderWidth: 1,
    borderColor: '#792f39'
  },
  errorText: { color: colors.danger, fontSize: 11 },
  detailContent: { padding: spacing.lg, paddingBottom: 180, gap: spacing.md },
  backButton: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  detailHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  detailTitle: { color: colors.text, fontSize: 23, lineHeight: 30, fontWeight: '800' },
  detailSubtitle: { color: colors.textMuted, fontSize: 12, lineHeight: 18, marginTop: 4 },
  description: { color: colors.textMuted, fontSize: 12, lineHeight: 19 },
  detailList: { gap: spacing.sm }
})
