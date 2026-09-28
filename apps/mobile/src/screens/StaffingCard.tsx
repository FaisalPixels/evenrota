import { useState } from 'react';
import { Text } from 'react-native';
import type { AppState, StaffingPlan } from '@rota/core';
import { Button, Card, Muted, Row } from '../ui/components';
import { space, theme } from '../ui/theme';

const ROWS: { key: keyof StaffingPlan; label: string }[] = [
  { key: 'teams', label: 'Teams' },
  { key: 'juniorResidents', label: 'Junior residents' },
  { key: 'seniorResidents', label: 'Senior residents' },
  { key: 'consultants', label: 'Consultants' },
];

/**
 * The department's planned headcount. Saving it creates placeholder people
 * until the counts are reached — never fewer, so the plan can only add.
 */
export function StaffingCard({
  state,
  onSave,
}: {
  state: AppState;
  onSave: (plan: StaffingPlan) => void;
}) {
  const [plan, setPlan] = useState<StaffingPlan>(
    state.staffingPlan ?? {
      teams: state.teams.length,
      juniorResidents: state.residents.filter((r) => r.grade === 'junior').length,
      seniorResidents: state.residents.filter((r) => r.grade === 'senior').length,
      consultants: state.consultants.length,
    },
  );

  const named: StaffingPlan = {
    teams: state.teams.length,
    juniorResidents: state.residents.filter((r) => r.grade === 'junior').length,
    seniorResidents: state.residents.filter((r) => r.grade === 'senior').length,
    consultants: state.consultants.length,
  };
  const complete = ROWS.every((row) => named[row.key] === plan[row.key]);

  return (
    <Card>
      <Muted>
        Your department's usual numbers, saved for every month. Applying the plan creates slots to
        name — it never removes anyone.
      </Muted>
      {ROWS.map((row) => (
        <Row key={row.key} style={styles.row}>
          <Text style={styles.label}>{row.label}</Text>
          <Row>
            <Button
              label="−"
              small
              onPress={() => setPlan({ ...plan, [row.key]: Math.max(0, plan[row.key] - 1) })}
            />
            <Text style={styles.count}>{plan[row.key]}</Text>
            <Button
              label="+"
              small
              onPress={() => setPlan({ ...plan, [row.key]: Math.min(60, plan[row.key] + 1) })}
            />
            <Text style={styles.named}>
              {named[row.key]} now
            </Text>
          </Row>
        </Row>
      ))}
      <Button
        label={complete ? 'Plan saved' : 'Save plan & create slots'}
        onPress={() => onSave(plan)}
        disabled={complete}
        tone="primary"
      />
    </Card>
  );
}

const styles = {
  row: { justifyContent: 'space-between', marginTop: space.sm },
  label: { fontSize: 15, fontWeight: '600', color: theme.text },
  count: { minWidth: 28, textAlign: 'center', fontSize: 16, fontWeight: '700', color: theme.text },
  named: { width: 52, fontSize: 11, color: theme.faint, textAlign: 'right' },
} as const;

export default StaffingCard;
