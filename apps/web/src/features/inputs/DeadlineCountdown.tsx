import { t } from '../../i18n';
import { Badge } from '../../ui';
import type { ISODate } from '@rota/engine';
import { todayISO } from './months';
import { deadlineCountdown } from './ops';

/**
 * Countdown Badge for a deadline on an ISO calendar day: "in {n} days",
 * "today", or "{n} days ago". The difference is calendar days on ISO
 * strings (the engine's diffDays), so the host time zone cannot shift it.
 * Strict colour from 3 days out, hard once passed.
 */
export function DeadlineCountdown({ date, today = todayISO() }: { date: ISODate; today?: ISODate }) {
  const { days, variant } = deadlineCountdown(date, today);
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
