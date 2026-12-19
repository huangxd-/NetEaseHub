import { FlatList, StyleSheet, Text, View } from 'react-native'
import type { UploadDraft } from '@neteasehub/shared'
import { formatDuration, joinArtists } from '@neteasehub/shared'
import { uploadManager } from '../services/upload-manager'
import { useMobileStore } from '../store'
import { colors, spacing } from '../theme'
import { Badge, Button, Card, EmptyState, ProgressBar, SectionTitle } from '../components/Common'

const STAGE_LABELS: Record<UploadDraft['stage'], string> = {
  queued: '等待中',
  resolving: '解析音源',
  downloading: '下载音频',
  tagging: '写入标签',
  uploading: '上传云盘',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
  skipped: '已跳过'
}

export function TasksPage() {
  const tasks = useMobileStore(state => state.tasks)
  const clearFinished = useMobileStore(state => state.clearFinished)
  const running = tasks.filter(task =>
    ['resolving', 'downloading', 'tagging', 'uploading'].includes(task.stage)
  ).length
  const queued = tasks.filter(task => task.stage === 'queued').length
  const failed = tasks.filter(task => task.stage === 'failed').length
  const completed = tasks.filter(task => task.stage === 'completed').length

  return (
    <View style={styles.page}>
      <FlatList
        ListEmptyComponent={
          <EmptyState
            message="在搜索或曲目页点击上传按钮，任务会显示在这里。应用重启后会恢复未完成任务。"
            title="暂无上传任务"
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.heading}>上传任务</Text>
            <Text style={styles.subheading}>下载并发 3 · 上传并发 1 · 每阶段最多重试 3 次</Text>
            <View style={styles.stats}>
              <Stat label="进行中" tone="accent" value={running} />
              <Stat label="等待" value={queued} />
              <Stat label="完成" tone="success" value={completed} />
              <Stat label="失败" tone={failed ? 'danger' : 'neutral'} value={failed} />
            </View>
            <View style={styles.actions}>
              <Button
                disabled={!failed}
                onPress={() => uploadManager.retryFailed()}
                variant="secondary"
              >
                重试失败项
              </Button>
              <Button
                disabled={!completed && !failed}
                onPress={() => void clearFinished()}
                variant="ghost"
              >
                清理已结束任务
              </Button>
            </View>
            <SectionTitle subtitle="任务状态会持久化到本地 SQLite" title="任务列表" />
          </View>
        }
        contentContainerStyle={styles.content}
        data={tasks.slice().sort((left, right) => right.createdAt - left.createdAt)}
        keyExtractor={item => item.id}
        renderItem={({ item }) => <TaskRow task={item} />}
        showsVerticalScrollIndicator={false}
      />
    </View>
  )
}

function Stat({
  label,
  value,
  tone = 'neutral'
}: {
  label: string
  value: number
  tone?: 'neutral' | 'accent' | 'success' | 'danger'
}) {
  const color =
    tone === 'accent'
      ? colors.accent
      : tone === 'success'
        ? colors.success
        : tone === 'danger'
          ? colors.danger
          : colors.text
  return (
    <Card style={styles.stat}>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </Card>
  )
}

function TaskRow({ task }: { task: UploadDraft }) {
  const active = ['resolving', 'downloading', 'tagging', 'uploading'].includes(task.stage)
  const tone =
    task.stage === 'completed'
      ? 'success'
      : task.stage === 'failed'
        ? 'danger'
        : task.stage === 'skipped' || task.stage === 'cancelled'
          ? 'warning'
          : 'accent'
  return (
    <Card style={styles.task}>
      <View style={styles.taskTop}>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={styles.taskTitle}>
            {task.metadata.title}
          </Text>
          <Text numberOfLines={1} style={styles.taskMeta}>
            {joinArtists(task.metadata.artists)} · {formatDuration(task.track.durationSec)}
            {task.resolvedQuality ? ` · ${task.resolvedQuality}` : ''}
          </Text>
        </View>
        <Badge tone={tone}>{STAGE_LABELS[task.stage]}</Badge>
      </View>
      <ProgressBar progress={task.progress} />
      <View style={styles.progressMeta}>
        <Text style={styles.progressText}>
          {Math.round(task.progress)}%
          {task.speedBytesPerSec
            ? ` · ${(task.speedBytesPerSec / 1024 / 1024).toFixed(2)} MB/s`
            : ''}
        </Text>
        {task.stage === 'queued' ? (
          <Button
            onPress={() => uploadManager.cancel(task.id)}
            style={styles.cancelButton}
            variant="ghost"
          >
            取消
          </Button>
        ) : null}
        {active ? <Text style={styles.runningText}>处理中…</Text> : null}
      </View>
      {task.error ? <Text style={styles.error}>{task.error}</Text> : null}
      {task.warning ? <Text style={styles.warning}>{task.warning}</Text> : null}
      {task.cloudSongId ? (
        <Text style={styles.cloudId}>云盘 ID：{task.cloudSongId}</Text>
      ) : null}
    </Card>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: 170, gap: spacing.sm },
  header: { gap: spacing.sm, marginBottom: spacing.sm },
  heading: { color: colors.text, fontSize: 28, fontWeight: '800' },
  subheading: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  stats: { flexDirection: 'row', gap: spacing.xs },
  stat: { flex: 1, alignItems: 'center', paddingVertical: spacing.md, gap: 2 },
  statValue: { fontSize: 24, fontWeight: '800' },
  statLabel: { color: colors.textMuted, fontSize: 10 },
  actions: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  task: { gap: spacing.sm },
  taskTop: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  taskTitle: { color: colors.text, fontWeight: '700', fontSize: 14 },
  taskMeta: { color: colors.textMuted, fontSize: 11, marginTop: 3 },
  progressMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  progressText: { color: colors.textMuted, fontSize: 10 },
  runningText: { color: colors.accent, fontSize: 10, fontWeight: '700' },
  cancelButton: { minHeight: 24 },
  error: { color: colors.danger, fontSize: 11, lineHeight: 17 },
  warning: { color: colors.warning, fontSize: 11, lineHeight: 17 },
  cloudId: { color: colors.textMuted, fontSize: 10 }
})
