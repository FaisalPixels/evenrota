import { isISODate, validateRota } from '@rota/engine';
import type { FairnessRow, MonthKey } from '@rota/engine';
import type { AppState } from '../../apps/web/src/state/types';
import { isPublished, latestCalls, monthInput, revisionLabel } from '../../apps/web/src/state/selectors';
import {
  band, bandStatus, balanceGaps, currentCounts, trainingYearMonths,
  ytdWithCarryOver, ytdWithoutCarryOver,
} from '../../apps/web/src/features/fairness/bands';

export interface FairnessRequest {
  state: AppState;
  departmentId: string;
  month: MonthKey;
}

export interface FairnessMeasure {
  id: string;
  value: number;
  target?: number;
  band?: { lo: number; hi: number };
  status?: 'within' | 'above' | 'below';
  exposure?: number;
}

function measure(id: string, value: number, target?: number, exposure?: number): FairnessMeasure {
  return {
    id, value,
    ...(target === undefined ? {} : { target, band: band(target), status: bandStatus(value, target) }),
    ...(exposure === undefined ? {} : { exposure }),
  };
}

/** View data only. Bands and YTD reuse the web helpers; the validator owns every count and target. */
export function runFairnessView(payload: unknown) {
  const request = payload as Partial<FairnessRequest> | null;
  if (!request || typeof request.month !== 'string' ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(request.month) || !isISODate(`${request.month}-01`)) {
    throw new Error('Choose a valid Rota month.');
  }
  const record = request.state?.departments?.find(item => item.department.id === request.departmentId);
  if (!record) throw new Error('The Department is no longer available.');
  const month = request.month;
  const department = record.department;
  const months = trainingYearMonths(department.trainingYearStartMonth, month);
  const carryOver = department.rules.fairness.carryOver;
  const rowsByMonth = new Map<MonthKey, FairnessRow[]>();
  for (const current of months) {
    const calls = latestCalls(record.months[current]);
    rowsByMonth.set(current, calls.length === 0 ? [] : validateRota({ ...monthInput(record, current), calls }).fairness);
  }
  const rows = rowsByMonth.get(month) ?? [];
  const burdenClasses = [...new Set([
    ...department.slots.map(slot => slot.burdenClass).filter((name): name is string => name !== undefined && name.trim() !== ''),
    ...[...rowsByMonth.values()].flatMap(list => list.flatMap(row => Object.keys(row.byBurden ?? {}))),
  ])];
  const doctorIds = [...new Set([...rowsByMonth.values()].flatMap(list => list.map(row => row.doctorId)))];
  const year = doctorIds.map(doctorId => {
    const history = months.map(current => rowsByMonth.get(current)?.find(row => row.doctorId === doctorId));
    const latest = history.filter((row): row is FairnessRow => row !== undefined).at(-1)!;
    return {
      doctorId, doctorName: latest.doctorName, gradeId: latest.gradeId,
      months: months.map((current, index) => ({ month: current, counts: currentCounts(history[index]) })),
      ytd: carryOver ? ytdWithCarryOver(history) : ytdWithoutCarryOver(history.map(currentCounts)),
    };
  });
  const presentedRows = rows.map(row => {
    const slots = department.slots.filter(slot => slot.gradeIds.includes(row.gradeId));
    const measures: FairnessMeasure[] = [
      measure('total', row.total, row.targetTotal),
      measure('weekend', row.weekend),
      measure('holiday', row.holiday),
    ];
    if (row.hours !== undefined) measures.push(measure('hours', row.hours, row.targetHours));
    if (row.night !== undefined) {
      for (const [key, target] of [
        ['night', row.targetNight], ['lateFinish', row.targetLateFinish],
        ['home', row.targetHome], ['backup', row.targetBackup],
      ] as const) {
        measures.push(measure(key, row[key] ?? 0, target, row.eligibleExposure?.[key]));
      }
      for (const name of burdenClasses) {
        measures.push(measure(`burden:${name}`, row.byBurden?.[name] ?? 0,
          row.targetByBurden?.[name], row.eligibleExposure?.[`burden:${name}`]));
      }
    }
    return {
      doctorId: row.doctorId, doctorName: row.doctorName, gradeId: row.gradeId,
      availableDays: row.availableDays, measures,
      slots: slots.map(slot => ({ id: slot.id, name: slot.name, count: row.bySlot[slot.id] ?? 0 })),
      balanceGaps: balanceGaps(row, slots),
      ytd: year.find(item => item.doctorId === row.doctorId)?.ytd ?? null,
    };
  });
  const monthRecord = record.months[month];
  return {
    value: {
      departmentId: department.id, departmentName: department.name, month, carryOver,
      draft: !isPublished(monthRecord),
      revisionLabel: isPublished(monthRecord) ? revisionLabel(monthRecord!.revisions.at(-1)!.number) : null,
      weekendUnit: department.rules.fairness.weekendUnit ?? 'episodes',
      grades: department.grades.map(grade => ({ id: grade.id, name: grade.name })),
      rows: presentedRows, months, year,
    },
    idsUsed: 0 as const,
  };
}
