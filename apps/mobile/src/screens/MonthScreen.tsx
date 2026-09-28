import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { monthView, previewAssignment, type AppState, type ISODate, type MonthKey, type Role, type Violation } from '@rota/core';
import { useRotaStore } from '../store';
import { Button, Card, Muted, Pill, Row, SectionTitle } from '../ui/components';
import { space, theme } from '../ui/theme';
import { shareIcal, sharePdf } from '../lib/share';

interface Props {
  state: AppState;
  month: MonthKey;
  departmentName: string;
  onShiftMonth: (delta: number) => void;
  onShare: (message: string) => void;
}

const WEEKDAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function MonthScreen({ state, month, departmentName, onShiftMonth, onShare }: Props) {
  const generate = useRotaStore((s) => s.generate);
  const assign = useRotaStore((s) => s.assign);
  const clearDay = useRotaStore((s) => s.clearDay);
  const publish = useRotaStore((s) => s.publish);
  const undo = useRotaStore((s) => s.undo);
  const [selected, setSelected] = useState<ISODate | null>(null);

  const view = useMemo(() => monthView(state, month), [state, month]);
  const rota = state.months[month];
  const assigned = view.summary.assigned;

  const runGenerate = () => {
    const result = generate(month, { relaxMinGap: false });
    onShare(
      result.complete && result.hardCount === 0
        ? `Generated ${month} — every date covered, no hard conflicts.`
        : result.complete
          ? `Generated ${month} — covered, but ${result.hardCount} conflict(s) to resolve.`
          : `Generated ${month} — ${result.uncovered.length} date(s) could not be covered.`,
    );
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Row style={styles.monthNav}>
        <Button label="‹" onPress={() => onShiftMonth(-1)} small />
        <Text style={styles.monthLabel}>{formatMonth(month)}</Text>
        <Button label="›" onPress={() => onShiftMonth(1)} small />
      </Row>

      <Row style={styles.statusRow}>
        <Pill
          label={!rota ? 'Not started' : rota.publishedAt ? (rota.isRevised ? 'Revised' : 'Published') : 'Draft'}
          tone={!rota ? 'neutral' : rota.publishedAt ? (rota.isRevised ? 'warn' : 'good') : 'accent'}
        />
        <Muted>
          {assigned}/{view.summary.daysInMonth} covered
        </Muted>
        {view.hardCount > 0 && <Pill label={`${view.hardCount} conflicts`} tone="bad" />}
        {view.hardCount === 0 && view.softCount > 0 && (
          <Pill label={`${view.softCount} notes`} tone="warn" />
        )}
      </Row>

      <View style={styles.weekdayRow}>
        {WEEKDAY_INITIALS.map((d, i) => (
          <Text key={i} style={styles.weekday}>
            {d}
          </Text>
        ))}
      </View>

      {view.rows.map((row, r) => (
        <View key={r} style={styles.weekRow}>
          {row.map((day) => (
            <DayCell
              key={day.date}
              day={day}
              grade={gradeOf(state, day.assignment.residentId)}
              selected={selected === day.date}
              onPress={() => setSelected(selected === day.date ? null : day.date)}
            />
          ))}
        </View>
      ))}

      <View style={styles.actions}>
        <Button label={assigned > 0 ? 'Regenerate' : 'Generate rota'} onPress={runGenerate} tone="primary" />
        <Button label="Undo" onPress={undo} />
        <Button label="PDF" onPress={() => sharePdf(state, month, departmentName).catch((e: Error) => onShare(e.message))} />
        <Button
          label="Calendar file"
          onPress={() => shareIcal(state, month).catch((e: Error) => onShare(e.message))}
        />
        <Button label="Publish" onPress={() => publish(month)} disabled={!rota || rota.publishedAt !== null} />
      </View>

      {selected && (
        <DayEditor
          date={selected}
          state={state}
          onAssign={(role, personId) => assign(month, selected, role, personId)}
          onClear={() => clearDay(month, selected)}
        />
      )}
    </ScrollView>
  );
}

function DayCell({
  day,
  selected,
  onPress,
  grade,
}: {
  day: ReturnType<typeof monthView>['rows'][number][number];
  selected: boolean;
  onPress: () => void;
  grade: string | null;
}) {
  const hard = day.violations.filter((v) => v.severity === 'hard').length;
  const covered = Boolean(day.residentName || day.consultantName);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${day.date}${day.residentName ? `, on call ${day.residentName}` : ', not covered'}`}
      onPress={onPress}
      style={[
        styles.cell,
        !day.inMonth && styles.cellOutside,
        selected && styles.cellSelected,
        hard > 0 && styles.cellBad,
      ]}
    >
      <Text style={[styles.cellDate, !day.inMonth && styles.cellDateOutside]}>
        {Number(day.date.slice(8))}
      </Text>
      <View style={styles.cellBadges}>
        {day.isHoliday && <Text style={styles.badgeHoliday}>PH</Text>}
        {day.orTeams.length > 0 && <Text style={styles.badgeOr}>OR</Text>}
      </View>
      <Text
        style={[styles.cellName, !covered && styles.cellMissing]}
        numberOfLines={2}
      >
        {day.residentName ? shortName(day.residentName) : '—'}
      </Text>
      <Text style={styles.cellSub} numberOfLines={1}>
        {grade ? `${grade} · ` : ''}
        {day.postCallResidentName ? `PC ${shortName(day.postCallResidentName)}` : ''}
      </Text>
    </Pressable>
  );
}

function DayEditor({
  date,
  state,
  onAssign,
  onClear,
}: {
  date: ISODate;
  state: AppState;
  onAssign: (role: Role, personId: string | null) => void;
  onClear: () => void;
}) {
  const month = date.slice(0, 7) as MonthKey;

  const residents = state.residents.map((r) => ({
    person: r,
    blocked: previewAssignment(state, month, date, r.id, 'resident'),
  }));
  const consultants = state.consultants.map((c) => ({
    person: c,
    blocked: previewAssignment(state, month, date, c.id, 'consultant'),
  }));

  return (
    <>
      <SectionTitle>{date}</SectionTitle>
      <Card>
        <Muted>Tap a name to put them on this date. Blocked people are shown with the reason.</Muted>
        <SectionTitle>Resident (24h)</SectionTitle>
        {residents.map(({ person, blocked }) => (
          <PersonRow
            key={person.id}
            name={person.name}
            teamName={[person.grade ? capitalize(person.grade) : null, teamName(state, person.teamId)]
              .filter(Boolean)
              .join(' · ')}
            blocked={blocked}
            onPress={() => onAssign('resident', person.id)}
          />
        ))}
        <SectionTitle>Consultant</SectionTitle>
        {consultants.map(({ person, blocked }) => (
          <PersonRow
            key={person.id}
            name={person.name}
            teamName={teamName(state, person.teamId)}
            blocked={blocked}
            onPress={() => onAssign('consultant', person.id)}
          />
        ))}
        <Button label="Clear this date" onPress={onClear} tone="danger" />
      </Card>
    </>
  );
}

function PersonRow({
  name,
  teamName,
  blocked,
  onPress,
}: {
  name: string;
  teamName: string;
  blocked: Violation[];
  onPress: () => void;
}) {
  const hard = blocked.filter((v) => v.severity === 'hard');
  const soft = blocked.filter((v) => v.severity === 'soft');
  const reason = hard[0]?.message ?? soft[0]?.message;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.personRow, pressed && styles.personRowPressed]}
    >
      <View style={{ flex: 1 }}>
        <Text style={styles.personName}>{name}</Text>
        <Text style={styles.personTeam}>{teamName}</Text>
        {reason && (
          <Text style={[styles.personReason, hard.length > 0 && styles.personReasonHard]}>
            {hard.length > 0 ? '✕ ' : '! '}
            {reason}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

function teamName(state: AppState, teamId: string): string {
  return state.teams.find((t) => t.id === teamId)?.name ?? 'No team';
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function shortName(name: string): string {
  return name.replace(/^Dr\.?\s+/, '');
}

/** The resident's grade, shown wherever the rota names them. */
function gradeOf(state: AppState, personId?: string): string | null {
  if (!personId) return null;
  const grade = state.residents.find((r) => r.id === personId)?.grade;
  return grade ? grade.charAt(0).toUpperCase() + grade.slice(1) : null;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function formatMonth(month: MonthKey): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m! - 1]} ${y}`;
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xl * 2, gap: space.sm },
  monthNav: { justifyContent: 'space-between' },
  monthLabel: { fontSize: 20, fontWeight: '800', color: theme.text },
  statusRow: { flexWrap: 'wrap', marginBottom: space.xs },
  weekdayRow: { flexDirection: 'row', marginTop: space.sm },
  weekday: { flex: 1, textAlign: 'center', fontSize: 11, color: theme.faint, fontWeight: '700' },
  weekRow: { flexDirection: 'row' },
  cell: {
    flex: 1,
    minHeight: 74,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.card,
    padding: 4,
    margin: 1,
    borderRadius: 6,
    justifyContent: 'space-between',
  },
  cellOutside: { backgroundColor: theme.bg, opacity: 0.55 },
  cellSelected: { borderColor: theme.accent, borderWidth: 2 },
  cellBad: { backgroundColor: theme.badSoft },
  cellDate: { fontSize: 11, fontWeight: '700', color: theme.muted },
  cellDateOutside: { color: theme.faint },
  cellBadges: { flexDirection: 'row', gap: 2 },
  badgeHoliday: { fontSize: 8, fontWeight: '800', color: theme.warn },
  badgeOr: { fontSize: 8, fontWeight: '800', color: theme.accent },
  cellName: { fontSize: 10, fontWeight: '600', color: theme.text },
  cellMissing: { color: theme.faint, fontWeight: '400' },
  cellSub: { fontSize: 8, color: theme.warn },
  actions: { marginTop: space.lg, gap: space.sm },
  personRow: {
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  personRowPressed: { backgroundColor: theme.accentSoft },
  personName: { fontSize: 15, fontWeight: '600', color: theme.text },
  personTeam: { fontSize: 12, color: theme.faint },
  personReason: { fontSize: 11, color: theme.warn, marginTop: 2 },
  personReasonHard: { color: theme.bad },
});
