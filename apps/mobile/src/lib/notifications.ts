import * as Notifications from 'expo-notifications';
import { addDays, formatHour, type AppState, type PersonId } from '@rota/core';

/**
 * Schedules a reminder the evening before each of this person's calls.
 *
 * Notifications are local: they are registered with the OS on this device and
 * never leave it, which is what makes reminders possible without a backend.
 * Calls in the past are skipped — a reminder for last Tuesday is noise.
 */
export async function scheduleMyCallReminder(
  state: AppState,
  personId: PersonId,
): Promise<number> {
  const now = new Date();
  const startHour = state.settings.callStartHour;

  await Notifications.cancelAllScheduledNotificationsAsync();

  const person = [...state.residents, ...state.consultants].find((p) => p.id === personId);
  if (!person) return 0;

  let scheduled = 0;
  for (const rota of Object.values(state.months)) {
    for (const [date, day] of Object.entries(rota.assignments)) {
      if (day.residentId !== personId && day.consultantId !== personId) continue;

      // The evening before: warn people before they have to think about it.
      const fire = new Date(`${addDays(date, -1)}T20:00:00`);
      if (fire.getTime() <= now.getTime()) continue;

      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'On call tomorrow',
          body: `${person.name} is on call from ${formatHour(startHour)} on ${date}.`,
          sound: true,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: fire,
        },
      });
      scheduled += 1;
    }
  }
  return scheduled;
}
