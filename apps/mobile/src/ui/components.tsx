import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { space, theme } from './theme';

export function Card({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

export function Button({
  label,
  onPress,
  tone = 'default',
  disabled,
  small,
}: {
  label: string;
  onPress: () => void;
  tone?: 'default' | 'primary' | 'danger' | 'ghost';
  disabled?: boolean;
  small?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        tone === 'primary' && styles.buttonPrimary,
        tone === 'danger' && styles.buttonDanger,
        tone === 'ghost' && styles.buttonGhost,
        disabled && styles.buttonDisabled,
        pressed && !disabled && styles.buttonPressed,
      ]}
    >
      <Text
        style={[
          styles.buttonLabel,
          small && styles.buttonLabelSmall,
          tone === 'primary' && styles.buttonLabelPrimary,
          tone === 'danger' && styles.buttonLabelDanger,
          disabled && styles.buttonLabelDisabled,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Pill({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'accent';
}) {
  return (
    <View
      style={[
        styles.pill,
        tone === 'good' && { backgroundColor: theme.goodSoft },
        tone === 'warn' && { backgroundColor: theme.warnSoft },
        tone === 'bad' && { backgroundColor: theme.badSoft },
        tone === 'accent' && { backgroundColor: theme.accentSoft },
      ]}
    >
      <Text
        style={[
          styles.pillText,
          tone === 'good' && { color: theme.good },
          tone === 'warn' && { color: theme.warn },
          tone === 'bad' && { color: theme.bad },
          tone === 'accent' && { color: theme.accent },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export function Muted({ children, style }: { children: ReactNode; style?: object }) {
  return <Text style={[styles.muted, style]}>{children}</Text>;
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.card,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
    padding: space.lg,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.faint,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: space.sm,
    marginTop: space.lg,
  },
  button: {
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.card,
    alignItems: 'center',
  },
  buttonSmall: { paddingVertical: space.sm, paddingHorizontal: space.md },
  buttonPrimary: { backgroundColor: theme.accent, borderColor: theme.accent },
  buttonDanger: { borderColor: theme.bad },
  buttonGhost: { borderColor: 'transparent', backgroundColor: 'transparent' },
  buttonDisabled: { opacity: 0.45 },
  buttonPressed: { opacity: 0.7 },
  buttonLabel: { fontSize: 15, fontWeight: '600', color: theme.text },
  buttonLabelSmall: { fontSize: 13 },
  buttonLabelPrimary: { color: '#fff' },
  buttonLabelDanger: { color: theme.bad },
  buttonLabelDisabled: { color: theme.faint },
  pill: {
    paddingHorizontal: space.sm,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: theme.bg,
    alignSelf: 'flex-start',
  },
  pillText: { fontSize: 11, fontWeight: '700', color: theme.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  muted: { color: theme.muted, fontSize: 13, lineHeight: 19 },
  empty: { padding: space.xl, alignItems: 'center', gap: space.sm },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: theme.text },
  emptyBody: { fontSize: 14, color: theme.muted, textAlign: 'center', lineHeight: 20 },
});
