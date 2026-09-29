import { t } from '../../i18n';
import { Badge } from '../../ui';
import { diffDays } from '@rota/engine';
import type { ISODate } from '@rota/engine';
import { todayISO } from './months';

/**
 * Countdown Badge for a deadline on an ISO calendar day: "in {n} days",
 * "today", or "{n} days ago". The difference is calendar days on ISO
 * strings (the engine's diffDays), so the host time zone cannot shift it.
 * Strict colour from 3 days out, hard once passed.
 */
export function DeadlineCountdown({ date, today = todayISO() }: { date: ISODate; today?: ISODate }) {
  const days = diffDays(today, date);
  const variant = days < 0 ? 'hard' : days <= 3 ? 'strict' : 'muted';
  const label =
    days < 0
      ? t('inputs.deadlines.passed', { n: -days })
      : days === 0
        ? t('inputs.deadlines.today')
        : t('inputs.deadlines.in', { n: days });
  return (
    <Badge variant={variant} data-testid={`deadline-countdown-${date}`}>
      {label}
    </Badge>
  );
}
