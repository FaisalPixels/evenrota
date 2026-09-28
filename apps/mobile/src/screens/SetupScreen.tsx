import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { addDays, todayISO, WEEKDAY_SHORT, type AppState, type ISODate, type Leave, type MonthKey, type Weekday } from '@rota/core';
import { useRotaStore } from '../store';
import { Button, Card, Muted, Pill, Row, SectionTitle } from '../ui/components';
import { space, theme } from '../ui/theme';
import { StaffingCard } from './StaffingCard';

interface Props {
  state: AppState;
  month: MonthKey;
}

export function SetupScreen({ state, month }: Props) {
  const {
    addTeam, updateTeam, removeTeam, addConsultant, addResident, updateResident,
    removeResident, removeConsultant, addLeave, removeLeave, addHolidays, removeHoliday,
    updateSettings, loadSample, setDepartmentName, departmentName, clearAll,
    setStaffingPlan, applyStaffingSlots,
  } = useRotaStore();

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <SectionTitle>Department</SectionTitle>
      <Card>
        <TextInput
          value={departmentName}
          onChangeText={setDepartmentName}
          placeholder="Department name"
          style={styles.input}
        />
      </Card>

      <StaffingCard
        state={state}
        onSave={(plan) => {
          setStaffingPlan(plan);
          applyStaffingSlots();
        }}
      />

      <SectionTitle>Teams and subspecialties</SectionTitle>
      {state.teams.map((team) => (
        <Card key={team.id}>
          <Row style={styles.spread}>
            <TextInput
              value={team.name}
              onChangeText={(name) => updateTeam(team.id, { name })}
              style={[styles.input, styles.flex]}
            />
            <Button label="✕" onPress={() => removeTeam(team.id)} tone="danger" small />
          </Row>
          <Muted>Theatre (OR) days</Muted>
        <DayToggles
          selected={team.orDays}
          onToggle={(day) =>
            updateTeam(team.id, {
              orDays: team.orDays.includes(day)
                ? team.orDays.filter((d) => d !== day)
                : [...team.orDays, day].sort((a, b) => a - b),
            })
          }
        />
          <Muted>Clinic (OPD) days</Muted>
        <DayToggles
          selected={team.opdDays}
          onToggle={(day) =>
            updateTeam(team.id, {
              opdDays: team.opdDays.includes(day)
                ? team.opdDays.filter((d) => d !== day)
                : [...team.opdDays, day].sort((a, b) => a - b),
            })
          }
        />
          <SectionTitle>Consultants</SectionTitle>
          {state.consultants.filter((c) => c.teamId === team.id).map((c) => (
            <Row key={c.id} style={styles.spread}>
              <Muted>{c.name}</Muted>
              <Button label="Remove" onPress={() => removeConsultant(c.id)} small />
            </Row>
          ))}
          <AddPerson placeholder="Consultant name" onAdd={(name) => addConsultant(name, team.id)} />
          <SectionTitle>Residents</SectionTitle>
          {state.residents.filter((r) => r.teamId === team.id).map((r) => (
            <View key={r.id} style={styles.residentBlock}>
              <Row style={styles.spread}>
                <TextInput
                  value={r.name}
                  onChangeText={(name) => updateResident(r.id, { name })}
                  style={[styles.input, styles.flex]}
                />
                <Button label="✕" onPress={() => removeResident(r.id)} tone="danger" small />
              </Row>
              <Row style={styles.gradeRow}>
                {(['junior', 'senior', ''] as const).map((grade) => (
                  <Button
                    key={grade || 'none'}
                    label={grade === '' ? 'Grade…' : grade === 'junior' ? 'Junior' : 'Senior'}
                    small
                    tone={r.grade === grade || (!r.grade && grade === '') ? 'primary' : 'default'}
                    onPress={() => updateResident(r.id, { grade: grade || undefined })}
                  />
                ))}
              </Row>
              <TextInput
                placeholder="Rotation start (YYYY-MM-DD)"
                value={r.rotationStart ?? ''}
                onChangeText={(v) => updateResident(r.id, { rotationStart: v || undefined })}
                style={styles.input}
                autoCapitalize="none"
              />
              <TextInput
                placeholder="Rotation end (YYYY-MM-DD)"
                value={r.rotationEnd ?? ''}
                onChangeText={(v) => updateResident(r.id, { rotationEnd: v || undefined })}
                style={styles.input}
                autoCapitalize="none"
              />
            </View>
          ))}
          <AddPerson placeholder="Resident name" onAdd={(name) => addResident(name, team.id)} />
        </Card>
      ))}
      <Button label="Add team" onPress={() => addTeam('New team')} />

      <SectionTitle>Leave</SectionTitle>
      <Card>
        <LeaveForm people={[...state.residents, ...state.consultants]} onAdd={addLeave} />
        {state.leaves.map((leave) => (
          <Row key={leave.id} style={styles.spread}>
            <Muted>
              {nameOf(state, leave.personId)} · {leave.start} → {leave.end}
            </Muted>
            <Button label="✕" onPress={() => removeLeave(leave.id)} tone="danger" small />
          </Row>
        ))}
      </Card>

      <SectionTitle>Public holidays</SectionTitle>
      <Card>
        <HolidaysForm onAdd={addHolidays} />
        {state.holidays.map((h) => (
          <Row key={h} style={styles.spread}>
            <Muted>{h}</Muted>
            <Button label="✕" onPress={() => removeHoliday(h)} tone="danger" small />
          </Row>
        ))}
      </Card>

      <SectionTitle>Rules</SectionTitle>
      <Card>
        <Row style={styles.spread}>
          <View style={styles.flex}>
            <Text style={styles.settingLabel}>Minimum clear nights between calls</Text>
            <Muted>Safety rest. 2 means at least one day off after a call.</Muted>
          </View>
          <Stepper
            value={state.settings.minGapDays}
            onChange={(minGapDays) => updateSettings({ minGapDays })}
          />
        </Row>
        <Row style={styles.spread}>
          <View style={styles.flex}>
            <Text style={styles.settingLabel}>Prefer the resident's own team</Text>
            <Muted>Choose the consultant from the on-call resident's team when possible.</Muted>
          </View>
          <Switch
            value={state.settings.preferSameTeamConsultant}
            onValueChange={(preferSameTeamConsultant) => updateSettings({ preferSameTeamConsultant })}
          />
        </Row>
        <Row style={styles.spread}>
          <View style={styles.flex}>
            <Text style={styles.settingLabel}>OR rules apply to consultants too</Text>
            <Muted>Keep a consultant off the phone on their team's operating day.</Muted>
          </View>
          <Switch
            value={state.settings.applyOrRulesToConsultants}
            onValueChange={(applyOrRulesToConsultants) => updateSettings({ applyOrRulesToConsultants })}
          />
        </Row>
        <Muted>Weekend: {state.settings.weekendDays.map((d) => WEEKDAY_SHORT[d]).join(' & ')}</Muted>
      </Card>

      <SectionTitle>Data</SectionTitle>
      <Card>
        <Button label="Load a sample department" onPress={() => loadSample(month)} />
        <View style={styles.spacer} />
        <Button label="Erase everything" onPress={clearAll} tone="danger" />
      </Card>
    </ScrollView>
  );
}

function DayToggles({ selected, onToggle }: { selected: Weekday[]; onToggle: (day: Weekday) => void }) {
  return (
    <Row style={styles.dayToggles}>
      {([0, 1, 2, 3, 4, 5, 6] as Weekday[]).map((day) => {
        const on = selected.includes(day);
        return (
          <Pressable
            key={day}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onToggle(day)}
            style={[styles.dayToggle, on && styles.dayToggleOn]}
          >
            <Text style={[styles.dayToggleText, on && styles.dayToggleTextOn]}>
              {WEEKDAY_SHORT[day]}
            </Text>
          </Pressable>
        );
      })}
    </Row>
  );
}

function AddPerson({ placeholder, onAdd }: { placeholder: string; onAdd: (name: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <Row style={styles.addRow}>
      <TextInput
        value={value}
        onChangeText={setValue}
        placeholder={placeholder}
        style={[styles.input, styles.flex]}
      />
      <Button
        label="Add"
        small
        onPress={() => {
          const name = value.trim();
          if (!name) return;
          onAdd(name);
          setValue('');
        }}
      />
    </Row>
  );
}

function LeaveForm({
  people,
  onAdd,
}: {
  people: { id: string; name: string }[];
  onAdd: (leave: Omit<Leave, 'id'>) => void;
}) {
  const [personId, setPersonId] = useState(people[0]?.id ?? '');
  const [start, setStart] = useState(todayISO());
  const [end, setEnd] = useState(addDays(todayISO(), 1));

  if (people.length === 0) return <Muted>Add people first.</Muted>;

  return (
    <View style={styles.leaveForm}>
      <Picker
        options={people.map((p) => ({ value: p.id, label: p.name }))}
        value={personId}
        onChange={setPersonId}
      />
      <Row>
        <TextInput value={start} onChangeText={setStart} style={[styles.input, styles.flex]} autoCapitalize="none" placeholder="From" />
        <TextInput value={end} onChangeText={setEnd} style={[styles.input, styles.flex]} autoCapitalize="none" placeholder="To" />
      </Row>
      <Button
        label="Add leave"
        small
        onPress={() => {
          if (!personId || start > end) return;
          onAdd({ personId, start: start as ISODate, end: end as ISODate, type: 'annual' });
        }}
      />
    </View>
  );
}

function HolidaysForm({ onAdd }: { onAdd: (dates: ISODate[]) => void }) {
  const [value, setValue] = useState('');
  return (
    <Row style={styles.addRow}>
      <TextInput
        value={value}
        onChangeText={setValue}
        placeholder="Holiday date (YYYY-MM-DD)"
        style={[styles.input, styles.flex]}
        autoCapitalize="none"
      />
      <Button
        label="Add"
        small
        onPress={() => {
          const date = value.trim();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
          onAdd([date as ISODate]);
          setValue('');
        }}
      />
    </Row>
  );
}

function Picker({
  options,
  value,
  onChange,
}: {
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <Row style={styles.spread}>
      <Text style={styles.settingLabel}>{options[index]?.label ?? '—'}</Text>
      <Row>
        <Button label="‹" small onPress={() => onChange(options[(index - 1 + options.length) % options.length]!.value)} />
        <Button label="›" small onPress={() => onChange(options[(index + 1) % options.length]!.value)} />
      </Row>
    </Row>
  );
}

function Stepper({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <Row>
      <Button label="−" small onPress={() => onChange(Math.max(0, value - 1))} />
      <Pill label={String(value)} tone="accent" />
      <Button label="+" small onPress={() => onChange(Math.min(7, value + 1))} />
    </Row>
  );
}

function nameOf(state: AppState, id: string): string {
  return [...state.residents, ...state.consultants].find((p) => p.id === id)?.name ?? 'Unknown';
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xl * 2 },
  card: { gap: space.sm },
  input: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    fontSize: 15,
    color: theme.text,
    backgroundColor: theme.card,
  },
  flex: { flex: 1 },
  spread: { justifyContent: 'space-between' },
  addRow: { marginTop: space.sm, alignItems: 'center' },
  spacer: { height: space.sm },
  dayToggles: { marginVertical: space.xs },
  dayToggle: {
    width: 38,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayToggleOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  dayToggleText: { fontSize: 12, fontWeight: '700', color: theme.muted },
  dayToggleTextOn: { color: '#fff' },
  residentBlock: { marginBottom: space.sm, gap: space.xs },
  gradeRow: { gap: space.xs },
  leaveForm: { gap: space.sm, marginBottom: space.md },
  settingLabel: { fontSize: 15, fontWeight: '600', color: theme.text },
});
