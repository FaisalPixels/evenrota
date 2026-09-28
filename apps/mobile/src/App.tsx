import { useEffect, useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { shiftMonth, todayISO, type MonthKey } from '@rota/core';
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { hydrateStore, useRotaStore } from './store';
import { TodayScreen } from './screens/TodayScreen';
import { MonthScreen } from './screens/MonthScreen';
import { SetupScreen } from './screens/SetupScreen';
import { FairnessScreen } from './screens/FairnessScreen';
import { ShareScreen } from './screens/ShareScreen';
import { space, theme } from './ui/theme';

type Tab = 'today' | 'month' | 'setup' | 'fairness' | 'share';

const TABS: { id: Tab; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'month', label: 'Rota' },
  { id: 'setup', label: 'Setup' },
  { id: 'fairness', label: 'Fairness' },
  { id: 'share', label: 'Share' },
];

export default function App() {
  const [tab, setTab] = useState<Tab>('today');
  const [ready, setReady] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [month, setMonth] = useState<MonthKey>(todayISO().slice(0, 7) as MonthKey);

  const state = useRotaStore((s) => s.state);
  const departmentName = useRotaStore((s) => s.departmentName);

  useEffect(() => {
    hydrateStore().finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!ready) {
    return (
      <SafeAreaView style={styles.loading}>
        <Text style={styles.loadingText}>Loading your rota…</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root}>
        <ExpoStatusBar style="dark" />
        <View style={styles.body}>
          {tab === 'today' && (
            <TodayScreen state={state} month={month} departmentName={departmentName} />
          )}
          {tab === 'month' && (
            <MonthScreen
              state={state}
              month={month}
              departmentName={departmentName}
              onShiftMonth={(delta) => setMonth((m) => shiftMonth(m, delta))}
              onShare={setToast}
            />
          )}
          {tab === 'setup' && <SetupScreen state={state} month={month} />}
          {tab === 'fairness' && <FairnessScreen state={state} month={month} />}
          {tab === 'share' && (
            <ShareScreen
              state={state}
              month={month}
              departmentName={departmentName}
              onShare={setToast}
            />
          )}
        </View>

        {toast && (
          <View style={styles.toast}>
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        )}

        <View style={styles.tabBar}>
          {TABS.map((t) => (
            <Pressable
              key={t.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t.id }}
              onPress={() => setTab(t.id)}
              style={styles.tab}
            >
              <Text style={[styles.tabLabel, tab === t.id && styles.tabLabelActive]}>{t.label}</Text>
              {tab === t.id && <View style={styles.tabUnderline} />}
            </Pressable>
          ))}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg },
  loadingText: { color: theme.muted, fontSize: 15 },
  body: { flex: 1 },
  toast: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    bottom: 70,
    backgroundColor: theme.text,
    borderRadius: 10,
    padding: space.md,
  },
  toastText: { color: '#fff', fontSize: 13, lineHeight: 18 },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: theme.border,
    backgroundColor: theme.card,
  },
  tab: { flex: 1, alignItems: 'center', paddingVertical: space.md, gap: 4 },
  tabLabel: { fontSize: 12, fontWeight: '600', color: theme.faint },
  tabLabelActive: { color: theme.accent },
  tabUnderline: { height: 2, width: 20, backgroundColor: theme.accent, borderRadius: 1 },
});
