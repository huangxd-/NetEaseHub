import type { ReactNode } from 'react'
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ImageStyle,
  type StyleProp,
  type TextStyle,
  type ViewStyle
} from 'react-native'
import { colors, radius, spacing } from '../theme'

export function Button({
  children,
  onPress,
  disabled,
  loading,
  variant = 'primary',
  style
}: {
  children: ReactNode
  onPress?: () => void
  disabled?: boolean
  loading?: boolean
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  style?: StyleProp<ViewStyle>
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'ghost' && styles.buttonGhost,
        variant === 'danger' && styles.buttonDanger,
        (disabled || loading) && styles.disabled,
        pressed && styles.pressed,
        style
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'primary' ? '#fff' : colors.text} size="small" />
      ) : (
        <Text
          style={[
            styles.buttonText,
            variant === 'secondary' && styles.buttonTextSecondary,
            variant === 'ghost' && styles.buttonTextGhost
          ]}
        >
          {children}
        </Text>
      )}
    </Pressable>
  )
}

export function Card({
  children,
  style,
  onPress
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
  onPress?: () => void
}) {
  if (!onPress) return <View style={[styles.card, style]}>{children}</View>
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && styles.pressed, style]}>
      {children}
    </Pressable>
  )
}

export function Badge({
  children,
  tone = 'neutral',
  style
}: {
  children: ReactNode
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger'
  style?: StyleProp<ViewStyle>
}) {
  return (
    <View
      style={[
        styles.badge,
        tone === 'accent' && styles.badgeAccent,
        tone === 'success' && styles.badgeSuccess,
        tone === 'warning' && styles.badgeWarning,
        tone === 'danger' && styles.badgeDanger,
        style
      ]}
    >
      <Text style={styles.badgeText}>{children}</Text>
    </View>
  )
}

export function TextField({
  value,
  onChangeText,
  placeholder,
  secureTextEntry,
  multiline,
  keyboardType,
  autoCapitalize,
  style,
  inputStyle
}: {
  value: string
  onChangeText: (value: string) => void
  placeholder?: string
  secureTextEntry?: boolean
  multiline?: boolean
  keyboardType?: 'default' | 'number-pad' | 'url'
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters'
  style?: StyleProp<ViewStyle>
  inputStyle?: StyleProp<TextStyle>
}) {
  return (
    <View style={[styles.inputWrap, style]}>
      <TextInput
        autoCapitalize={autoCapitalize}
        keyboardType={keyboardType}
        multiline={multiline}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        secureTextEntry={secureTextEntry}
        style={[styles.input, multiline && styles.inputMultiline, inputStyle]}
        value={value}
      />
    </View>
  )
}

export function Cover({
  uri,
  size = 48,
  style
}: {
  uri?: string
  size?: number
  style?: StyleProp<ImageStyle>
}) {
  if (uri) {
    return (
      <Image
        source={{ uri }}
        style={[{ width: size, height: size, borderRadius: 10 }, style]}
      />
    )
  }
  return (
    <View
      style={[
        styles.coverFallback,
        { width: size, height: size, borderRadius: Math.max(8, size / 7) },
        style
      ]}
    >
      <Text style={{ color: colors.accent, fontSize: Math.max(14, size / 2.3) }}>♪</Text>
    </View>
  )
}

export function SectionTitle({
  title,
  subtitle,
  right
}: {
  title: string
  subtitle?: string
  right?: ReactNode
}) {
  return (
    <View style={styles.sectionTitle}>
      <View style={{ flex: 1 }}>
        <Text style={styles.sectionTitleText}>{title}</Text>
        {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  )
}

export function EmptyState({ title, message }: { title: string; message: string }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyIcon}>♫</Text>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyMessage}>{message}</Text>
    </View>
  )
}

export function Sheet({
  visible,
  title,
  onClose,
  children,
  footer
}: {
  visible: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.sheetOverlay}>
        <Pressable onPress={onClose} style={StyleSheet.absoluteFill} />
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>{title}</Text>
            <Button onPress={onClose} variant="ghost" style={styles.closeButton}>
              ✕
            </Button>
          </View>
          <ScrollView
            contentContainerStyle={styles.sheetContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
          {footer ? <View style={styles.sheetFooter}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  )
}

export function ToggleRow({
  label,
  description,
  value,
  onValueChange
}: {
  label: string
  description?: string
  value: boolean
  onValueChange: (value: boolean) => void
}) {
  return (
    <Pressable onPress={() => onValueChange(!value)} style={styles.toggleRow}>
      <View style={{ flex: 1 }}>
        <Text style={styles.toggleLabel}>{label}</Text>
        {description ? <Text style={styles.toggleDescription}>{description}</Text> : null}
      </View>
      <View style={[styles.toggle, value && styles.toggleOn]}>
        <View style={[styles.toggleThumb, value && styles.toggleThumbOn]} />
      </View>
    </Pressable>
  )
}

export function ProgressBar({ progress }: { progress: number }) {
  return (
    <View style={styles.progressTrack}>
      <View
        style={[
          styles.progressFill,
          { width: `${Math.max(0, Math.min(100, progress))}%` }
        ]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  button: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    borderWidth: 1,
    borderColor: 'transparent'
  },
  buttonPrimary: { backgroundColor: colors.accent },
  buttonSecondary: { backgroundColor: colors.surfaceRaised, borderColor: colors.borderStrong },
  buttonGhost: { backgroundColor: 'transparent', paddingHorizontal: spacing.sm },
  buttonDanger: { backgroundColor: colors.accentSoft, borderColor: colors.danger },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  buttonTextSecondary: { color: colors.text },
  buttonTextGhost: { color: colors.textMuted, fontSize: 18 },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.72 },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md
  },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border
  },
  badgeAccent: { backgroundColor: colors.accentSoft, borderColor: '#7b2941' },
  badgeSuccess: { backgroundColor: '#143b2e', borderColor: '#27694f' },
  badgeWarning: { backgroundColor: '#392d16', borderColor: '#735a24' },
  badgeDanger: { backgroundColor: '#3d1b20', borderColor: '#792f39' },
  badgeText: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  inputWrap: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    minHeight: 44,
    justifyContent: 'center'
  },
  input: {
    color: colors.text,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 15
  },
  inputMultiline: { minHeight: 110, textAlignVertical: 'top' },
  coverFallback: {
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  sectionTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.sm
  },
  sectionTitleText: { color: colors.text, fontSize: 17, fontWeight: '800' },
  sectionSubtitle: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  empty: { alignItems: 'center', padding: spacing.xxl },
  emptyIcon: { color: colors.accent, fontSize: 34, marginBottom: spacing.sm },
  emptyTitle: { color: colors.text, fontWeight: '700', fontSize: 16 },
  emptyMessage: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: spacing.xs
  },
  sheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay
  },
  sheet: {
    maxHeight: '92%',
    minHeight: 280,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    overflow: 'hidden'
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    marginTop: spacing.sm
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm
  },
  sheetTitle: { flex: 1, color: colors.text, fontWeight: '800', fontSize: 19 },
  closeButton: { minHeight: 34 },
  sheetContent: { padding: spacing.lg, paddingTop: spacing.sm, gap: spacing.md },
  sheetFooter: {
    padding: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    flexDirection: 'row',
    gap: spacing.sm
  },
  toggleRow: { flexDirection: 'row', gap: spacing.md, paddingVertical: spacing.sm },
  toggleLabel: { color: colors.text, fontSize: 14, fontWeight: '600' },
  toggleDescription: { color: colors.textMuted, fontSize: 12, lineHeight: 18, marginTop: 3 },
  toggle: {
    width: 46,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.border,
    padding: 3
  },
  toggleOn: { backgroundColor: colors.accent },
  toggleThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.text
  },
  toggleThumbOn: { alignSelf: 'flex-end' },
  progressTrack: {
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: colors.border
  },
  progressFill: { height: '100%', borderRadius: 3, backgroundColor: colors.accent }
})
