import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { todayInfo, type AppState, type MonthKey } from '@rota/core';
import { Card, EmptyState, Muted, Pill, Row, SectionTitle } from '../ui/components';
import { space, theme } from '../ui/theme';

interface Props {
  state: AppState;
  month: MonthKey;
  departmentName: string;
}

function Person({ role, name }: { role: string; name?: string }) {
  return (
    <View style={styles.person}>
      <Text style={styles.personRole}>{role}</Text>
      <Text style={[styles.personName, !name && styles.personMissing]}>
        {name ?? 'not covered'}
      </Text>
    </View>
  );
}

export function TodayScreen({ state, month, departmentName }: Props) {
  const info = todayInfo(state);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>{departmentName}</Text>
      <Muted>{formatLong(info.today)}</Muted>

      {state.residents.length === 0 ? (
        <EmptyState
          title="No rota yet"
          body="Set up your teams and residents on the Setup tab, then generate the month."
        />
      ) : (
        <>
          <SectionTitle>On call today</SectionTitle>
          <Card>
            <Person role="Resident (24h)" name={info.residentName} />
            <View style={styles.divider} />
            <Person role="Consultant" name={info.consultantName} />
          </Card>

          {(info.postCallResidentName || info.postCallConsultantName) && (
            <>
              <SectionTitle>Post-call (recovering)</SectionTitle>
              <Card>
                {info.postCallResidentName && (
                  <Person role="Resident" name={info.postCallResidentName} />
                )}
                {info.postCallConsultantName && (
                  <Person role="Consultant" name={info.postCallConsultantName} />
                )}
              </Card>
            </>
          )}

          {info.myNextCall && (
            <>
              <SectionTitle>Your next call</SectionTitle>
              <Card>
                <Row style={styles.spread}>
                  <Text style={styles.bigDate}>{formatShort(info.myNextCall.date)}</Text>
                  <Pill
                    label={
                      info.myNextCall.daysAway === 0
                        ? 'today'
                        : `in ${info.myNextCall.daysAway} day${info.myNextCall.daysAway === 1 ? '' : 's'}`
                    }
                    tone={info.myNextCall.daysAway <= 2 ? 'warn' : 'accent'}
                  />
                </Row>
                {info.myPostCall && (
                  <Muted>You are also post-call today, so plan a light day.</Muted>
                )}
              </Card>
            </>
          )}

          {(info.orTeams.length > 0 || info.opdTeams.length > 0 || info.onLeave.length > 0) && (
            <>
              <SectionTitle>Department today</SectionTitle>
              <Card>
                {info.orTeams.length > 0 && (
                  <Row style={styles.fact}>
                    <Pill label="Theatre" tone="accent" />
                    <Muted>{info.orTeams.join(', ')}</Muted>
                  </Row>
                )}
                {info.opdTeams.length > 0 && (
                  <Row style={styles.fact}>
                    <Pill label="Clinic pm" tone="accent" />
                    <Muted>{info.opdTeams.join(', ')}</Muted>
                  </Row>
                )}
                {info.onLeave.length > 0 && (
                  <Row style={styles.fact}>
                    <Pill label="On leave" tone="warn" />
                    <Muted>{info.onLeave.join(', ')}</Muted>
                  </Row>
                )}
              </Card>
            </>
          )}
        </>
      )}

      <Muted style={styles.footnote}>Showing {month}</Muted>
    </ScrollView>
  );
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function parse(iso: string): { y: number; m: number; d: number; w: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { y: y!, m: m!, d: d!, w: new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay() };
}

function formatLong(iso: string): string {
  const { y, m, d, w } = parse(iso);
  return `${WEEKDAYS[w]}, ${d} ${MONTHS[m - 1]} ${y}`;
}

function formatShort(iso: string): string {
  const { m, d } = parse(iso);
  return `${d} ${MONTHS[m - 1].slice(0, 3)}`;
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xl * 2, gap: 2 },
  title: { fontSize: 26, fontWeight: '800', color: theme.text },
  person: { gap: 2 },
  personRole: { fontSize: 12, color: theme.faint, textTransform: 'uppercase', letterSpacing: 0.5 },
  personName: { fontSize: 20, fontWeight: '700', color: theme.text },
  personMissing: { color: theme.bad, fontWeight: '600' },
  divider: { height: 1, backgroundColor: theme.border, marginVertical: space.md },
  spread: { justifyContent: 'space-between' },
  bigDate: { fontSize: 22, fontWeight: '800', color: theme.text },
  fact: { marginBottom: space.sm, alignItems: 'flex-start' },
  footnote: { marginTop: space.xl, textAlign: 'center', color: theme.faint },
});
