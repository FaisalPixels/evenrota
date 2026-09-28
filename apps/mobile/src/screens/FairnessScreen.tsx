import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { fairnessReport, type AppState, type MonthKey, type PersonStats } from '@rota/core';
import { Card, EmptyState, Muted, SectionTitle } from '../ui/components';
import { space, theme } from '../ui/theme';

export function FairnessScreen({ state, month }: { state: AppState; month: MonthKey }) {
  const report = fairnessReport(state, month);
  const { summary } = report;

  if (summary.callsAssigned === 0) {
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <EmptyState
          title="Nothing to compare yet"
          body="Generate the month and the call counts per person appear here."
        />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.statRow}>
        <Stat label="Calls assigned" value={`${summary.callsAssigned}/${summary.daysInMonth}`} />
        <Stat label="Resident spread" value={String(summary.residentSpread)} />
        <Stat label="Consultant spread" value={String(summary.consultantSpread)} />
      </View>

      {summary.busiestResident && summary.residentSpread > 1 && (
        <Muted>
          The spread is more than one call. That usually means someone is on leave, off rotation, or
          blocked by their operating list — check their row before adjusting.
        </Muted>
      )}

      <SectionTitle>Residents</SectionTitle>
      <Card style={styles.table}>
        <TableHeader labels={['Name', 'Calls', 'Gap', 'Wknd', 'Hol']} />
        {report.residents.map((p) => (
          <PersonRow key={p.personId} person={p} />
        ))}
      </Card>

      <SectionTitle>Consultants</SectionTitle>
      <Card style={styles.table}>
        <TableHeader labels={['Name', 'Calls', 'Wknd', 'Hol']} consultant />
        {report.consultants.map((p) => (
          <PersonRow key={p.personId} person={p} consultant />
        ))}
      </Card>
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label.toUpperCase()}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

function TableHeader({ labels, consultant }: { labels: string[]; consultant?: boolean }) {
  return (
    <View style={styles.row}>
      {labels.map((label, i) => (
        <Text
          key={label}
          style={[styles.cell, styles.header, i > 0 && styles.cellNarrow, i === 0 && styles.cellName]}
        >
          {label}
        </Text>
      ))}
      {consultant && <View style={styles.cellName} />}
    </View>
  );
}

function PersonRow({ person, consultant }: { person: PersonStats; consultant?: boolean }) {
  return (
    <View style={styles.row}>
      <View style={styles.cellName}>
        <Text style={styles.name} numberOfLines={1}>
          {person.name}
        </Text>
        <View style={styles.barTrack}>
          <View
            style={[
              styles.barFill,
              { width: `${Math.min(100, (person.total / 8) * 100)}%` },
              person.total === 0 && styles.barEmpty,
            ]}
          />
        </View>
      </View>
      <Text style={[styles.cell, styles.cellNarrow]}>{person.total}</Text>
      {consultant ? (
        <>
          <Text style={[styles.cell, styles.cellNarrow]}>{person.weekend}</Text>
          <Text style={[styles.cell, styles.cellNarrow]}>{person.holiday}</Text>
          <View style={styles.cellName} />
        </>
      ) : (
        <>
          <Text style={[styles.cell, styles.cellNarrow]}>
            {person.avgGapDays ? person.avgGapDays.toFixed(1) : '—'}
          </Text>
          <Text style={[styles.cell, styles.cellNarrow]}>{person.weekend}</Text>
          <Text style={[styles.cell, styles.cellNarrow]}>{person.holiday}</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xl * 2 },
  statRow: { flexDirection: 'row', gap: space.sm },
  stat: { flex: 1, backgroundColor: theme.card, borderRadius: theme.radius, borderWidth: 1, borderColor: theme.border, padding: space.md },
  statLabel: { fontSize: 9, color: theme.faint, fontWeight: '700', letterSpacing: 0.4 },
  statValue: { fontSize: 22, fontWeight: '800', color: theme.text, marginTop: 2 },
  table: { paddingVertical: space.sm, paddingHorizontal: space.md },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  cell: { fontSize: 13, color: theme.text },
  cellNarrow: { width: 42, textAlign: 'right' },
  cellName: { flex: 1 },
  header: { fontSize: 10, color: theme.faint, fontWeight: '700', textTransform: 'uppercase' },
  name: { fontSize: 13, color: theme.text, fontWeight: '600' },
  barTrack: { height: 4, backgroundColor: theme.bg, borderRadius: 2, marginTop: 3 },
  barFill: { height: 4, backgroundColor: theme.accent, borderRadius: 2 },
  barEmpty: { backgroundColor: theme.border },
});
