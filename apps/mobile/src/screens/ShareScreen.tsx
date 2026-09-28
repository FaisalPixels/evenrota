import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import type { AppState, MonthKey } from '@rota/core';
import { useRotaStore } from '../store';
import { Button, Card, Muted, Row, SectionTitle } from '../ui/components';
import { space, theme } from '../ui/theme';
import { pickBackupFile, shareBackup, shareCsv, shareIcal, sharePdf } from '../lib/share';
import { scheduleMyCallReminder } from '../lib/notifications';

interface Props {
  state: AppState;
  month: MonthKey;
  departmentName: string;
  onShare: (message: string) => void;
}

export function ShareScreen({ state, month, departmentName, onShare }: Props) {
  const { exportBackup, importBackup, updateSettings } = useRotaStore();
  const [me, setMe] = useState(state.settings.currentUserId ?? '');
  const myName = [...state.residents, ...state.consultants].find((p) => p.id === me)?.name;

  const run = (fn: () => Promise<unknown>) => {
    fn().catch((e: Error) => onShare(e.message));
  };

  const importFromFiles = async () => {
    try {
      const json = await pickBackupFile();
      if (!json) return;
      const result = importBackup(json, 'replace');
      onShare(result.message);
    } catch (e) {
      onShare(e instanceof Error ? e.message : 'Could not read that file.');
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <SectionTitle>Send the rota</SectionTitle>
      <Card>
        <Muted>Everything leaves the phone through the iOS share sheet.</Muted>
        <View style={styles.spacer} />
        <Button label="Share as PDF" onPress={() => run(() => sharePdf(state, month, departmentName))} tone="primary" />
        <Button label="Share as CSV (Excel)" onPress={() => run(() => shareCsv(state, month))} />
        <Button label="Share whole-department calendar" onPress={() => run(() => shareIcal(state, month))} />
        {myName && (
          <Button
            label={`Share my calendar (${myName})`}
            onPress={() => run(() => shareIcal(state, month, me, myName))}
          />
        )}
      </Card>

      <SectionTitle>Reminders</SectionTitle>
      <Card>
        <Muted>
          Pick yourself to get a local notification the evening before each of your calls. Nothing is
          sent anywhere — the reminder is scheduled on this phone only.
        </Muted>
        <View style={styles.spacer} />
        <Row style={styles.spread}>
          <Text style={styles.settingLabel}>This phone belongs to</Text>
        </Row>
        <Row style={styles.people}>
          {state.residents.map((r) => (
            <Button
              key={r.id}
              label={r.name.replace(/^Dr\.?\s+/, '')}
              small
              tone={me === r.id ? 'primary' : 'default'}
              onPress={() => {
                setMe(r.id);
                updateSettings({ currentUserId: r.id });
              }}
            />
          ))}
        </Row>
        {me && (
          <Button
            label="Schedule my reminders"
            onPress={async () => {
              try {
                const count = await scheduleMyCallReminder(state, me);
                await Notifications.scheduleNotificationAsync({
                  content: { title: 'Reminders scheduled', body: `${count} call(s) added to this phone.` },
                  trigger: null,
                });
                onShare(`Scheduled ${count} reminder(s) for ${month}.`);
              } catch (e) {
                onShare(e instanceof Error ? e.message : 'Could not schedule reminders.');
              }
            }}
          />
        )}
      </Card>

      <SectionTitle>Back up</SectionTitle>
      <Card>
        <Muted>
          The rota lives only on this device. Export a backup before switching phones, and import it
          on the new one.
        </Muted>
        <View style={styles.spacer} />
        <Button label="Export backup (JSON)" onPress={() => run(() => shareBackup(exportBackup()))} />
        <Button label="Import backup from Files" onPress={importFromFiles} />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xl * 2 },
  spacer: { height: space.sm },
  spread: { justifyContent: 'space-between' },
  people: { flexWrap: 'wrap', marginVertical: space.sm },
  settingLabel: { fontSize: 15, fontWeight: '600', color: theme.text },
});
