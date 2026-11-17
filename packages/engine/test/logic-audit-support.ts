interface AuditCall {
  date: string;
  slotId: string;
  doctorId: string;
}

interface AuditSlot {
  id: string;
  gradeIds: string[];
  weekdays?: number[];
  count?: { weekday: number; weekend?: number; holiday?: number };
  hours: {
    weekday: { start: string; hours: number };
    weekend?: { start: string; hours: number };
    holiday?: { start: string; hours: number };
  };
  countsAsCall?: boolean;
  nightFloat?: object;
}

interface AuditDoctor {
  id: string;
  gradeId: string;
  activeFrom?: string;
  activeTo?: string;
  exception?: { excludedSlotIds?: string[]; blockedWeekdays?: number[] };
}

interface AuditInput {
  month: string;
  department: {
    doctors: AuditDoctor[];
    slots: AuditSlot[];
    weekendDays: number[];
    holidays: { from: string; to: string }[];
    trainingYearStartMonth: number;
    rules: {
      minRest: { strength: string; hours: number };
      postCallOff: { strength: string };
      fairness: { carryOver: boolean; weekendUnit?: 'episodes' | 'days' | 'hours' };
    };
  };
  leaves?: { doctorId: string; from: string; to: string }[];
  dayOffRequests?: { doctorId: string; date: string; status: string }[];
  history?: AuditCall[];
}

interface AuditEmpty {
  date: string;
  slotId: string;
  message?: string;
  required?: number;
  assigned?: number;
  missing?: number;
}

interface AuditFairnessRow {
  doctorId: string;
  total: number;
  weekend: number;
  holiday: number;
  bySlot: Record<string, number>;
}

interface AuditResult {
  status: string;
  calls: AuditCall[];
  empty: AuditEmpty[];
  fairness: AuditFairnessRow[];
  warnings: string[];
}

interface CallInterval {
  call: AuditCall;
  start: number;
  end: number;
  postCallDate?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export function checkGeneratedRota(input: AuditInput, result: AuditResult): string[] {
  const issues: string[] = [];
  const dates = datesInMonth(input.month);
  if (dates.length === 0) return [`invalid audit month: ${input.month}`];

  const dateSet = new Set(dates);
  const doctors = new Map(input.department.doctors.map(doctor => [doctor.id, doctor]));
  const slots = new Map(input.department.slots.map(slot => [slot.id, slot]));
  const assigned = new Map<string, number>();
  const identities = new Set<string>();
  const doctorDates = new Set<string>();
  const intervalByDoctor = new Map<string, CallInterval[]>();

  const addInterval = (call: AuditCall): void => {
    const slot = slots.get(call.slotId);
    if (!slot) return;
    const interval = callInterval(call, slot, input);
    if (!interval) return;
    const list = intervalByDoctor.get(call.doctorId) ?? [];
    list.push(interval);
    intervalByDoctor.set(call.doctorId, list);
  };

  for (const call of result.calls) {
    const dateStart = utcStartOfDay(call.date);
    const dateIsInMonth = dateStart !== undefined && dateSet.has(call.date);
    const doctor = doctors.get(call.doctorId);
    const slot = slots.get(call.slotId);
    const identity = JSON.stringify([call.date, call.slotId, call.doctorId]);
    const doctorDate = JSON.stringify([call.date, call.doctorId]);

    if (!dateIsInMonth) issues.push(`Call ${identity} is outside ${input.month} or has an invalid date`);
    if (!doctor) issues.push(`Call ${identity} names an unknown Doctor`);
    if (!slot) issues.push(`Call ${identity} names an unknown Slot`);
    if (identities.has(identity)) issues.push(`duplicate Call ${identity}`);
    if (doctorDates.has(doctorDate)) issues.push(`Doctor ${call.doctorId} has more than one Call on ${call.date}`);
    identities.add(identity);
    doctorDates.add(doctorDate);

    if (dateIsInMonth && doctor && slot && dateStart !== undefined) {
      const weekday = new Date(dateStart).getUTCDay();
      const key = cellKey(call.date, call.slotId);
      assigned.set(key, (assigned.get(key) ?? 0) + 1);

      if (doctor.activeFrom && call.date < doctor.activeFrom) issues.push(`Doctor ${doctor.id} is not active on ${call.date}`);
      if (doctor.activeTo && call.date > doctor.activeTo) issues.push(`Doctor ${doctor.id} is not active on ${call.date}`);
      if (!slot.gradeIds.includes(doctor.gradeId)) issues.push(`Doctor ${doctor.id} Grade is not eligible for Slot ${slot.id}`);
      if (slot.weekdays && !slot.weekdays.includes(weekday)) issues.push(`Slot ${slot.id} is not running on ${call.date}`);
      if (doctor.exception?.excludedSlotIds?.includes(slot.id)) issues.push(`Doctor ${doctor.id} is excluded from Slot ${slot.id}`);
      if (doctor.exception?.blockedWeekdays?.includes(weekday)) issues.push(`Doctor ${doctor.id} is blocked on weekday ${weekday}`);
      if ((input.leaves ?? []).some(leave => leave.doctorId === doctor.id && leave.from <= call.date && call.date <= leave.to)) {
        issues.push(`Doctor ${doctor.id} is on Leave on ${call.date}`);
      }
      if ((input.dayOffRequests ?? []).some(request => request.doctorId === doctor.id && request.date === call.date && request.status === 'approved')) {
        issues.push(`Doctor ${doctor.id} has an approved day off on ${call.date}`);
      }
    }

    if (doctor && slot) addInterval(call);
  }

  const emptyByCell = new Map<string, AuditEmpty[]>();
  for (const empty of result.empty) {
    if (!dateSet.has(empty.date)) issues.push(`reported shortage on ${empty.date} is outside ${input.month}`);
    if (!slots.has(empty.slotId)) issues.push(`reported shortage names unknown Slot ${empty.slotId}`);
    if (typeof empty.message !== 'string' || empty.message.trim() === '') {
      issues.push(`reported shortage on ${empty.date} for Slot ${empty.slotId} has no reason text`);
    }
    const key = cellKey(empty.date, empty.slotId);
    const entries = emptyByCell.get(key) ?? [];
    entries.push(empty);
    emptyByCell.set(key, entries);
  }

  for (const date of dates) {
    const weekday = new Date(utcStartOfDay(date)!).getUTCDay();
    for (const slot of input.department.slots) {
      const key = cellKey(date, slot.id);
      const assignedCount = assigned.get(key) ?? 0;
      const demand = slotDemand(input, slot, date, weekday);
      const missing = Math.max(0, demand - assignedCount);
      const entries = emptyByCell.get(key) ?? [];
      const reportedMissing = entries.reduce((total, entry) => total + (entry.missing ?? 1), 0);

      if (assignedCount > demand) issues.push(`Slot ${slot.id} on ${date} has ${assignedCount} Calls for demand ${demand}`);
      if (assignedCount + reportedMissing !== demand) {
        issues.push(`Slot ${slot.id} on ${date}: assigned ${assignedCount} plus reported missing ${reportedMissing} does not equal demand ${demand}`);
      }
      if (entries.length !== (missing > 0 ? 1 : 0)) {
        issues.push(`Slot ${slot.id} on ${date} has ${entries.length} shortage reports for missing demand ${missing}`);
      }
      for (const entry of entries) {
        if (entry.required !== undefined && entry.required !== demand) issues.push(`Slot ${slot.id} on ${date} reports required ${entry.required}, expected ${demand}`);
        if (entry.assigned !== undefined && entry.assigned !== assignedCount) issues.push(`Slot ${slot.id} on ${date} reports assigned ${entry.assigned}, counted ${assignedCount}`);
      }
    }
  }

  for (const call of input.history ?? []) addInterval(call);
  for (const [doctorId, intervals] of intervalByDoctor) {
    if (!doctors.has(doctorId)) continue;
    intervals.sort((a, b) => a.start - b.start);
    let latestEnd = Number.NEGATIVE_INFINITY;
    let latestCall: AuditCall | undefined;
    const postCallDates = new Set<string>();

    for (const interval of intervals) {
      if (interval.start < latestEnd) {
        issues.push(`Doctor ${doctorId} has overlapping Calls around ${latestCall?.date} and ${interval.call.date}`);
      }
      if (input.department.rules.minRest.strength === 'hard' && latestEnd !== Number.NEGATIVE_INFINITY) {
        const restMinutes = (interval.start - latestEnd) / MINUTE_MS;
        if (restMinutes < input.department.rules.minRest.hours * 60) {
          issues.push(`Doctor ${doctorId} has ${restMinutes} minutes rest before ${interval.call.date}; Hard minimum is ${input.department.rules.minRest.hours} hours`);
        }
      }
      if (input.department.rules.postCallOff.strength === 'hard' && postCallDates.has(interval.call.date)) {
        issues.push(`Doctor ${doctorId} has a Call on the Hard Post-call Day ${interval.call.date}`);
      }

      if (interval.postCallDate) postCallDates.add(interval.postCallDate);
      if (interval.end > latestEnd) {
        latestEnd = interval.end;
        latestCall = interval.call;
      }
    }
  }

  if (result.status === 'failed' && !result.warnings.some(warning =>
    typeof warning === 'string' && warning.trim() !== '' && /could not|couldn't|failed|unable|error/i.test(warning),
  )) {
    issues.push('failed generation has no clear warning');
  }

  const expectedFairness = new Map(input.department.doctors.map(doctor => [doctor.id, {
    total: 0,
    weekend: 0,
    holiday: 0,
    bySlot: Object.create(null) as Record<string, number>,
    weekendEpisodes: new Set<string>(),
    weekendDates: new Set<string>(),
    weekendHours: 0,
  }]));
  const yearStart = trainingYearStart(input.month, input.department.trainingYearStartMonth);
  const earlierWeekendEpisodes = new Map<string, Set<string>>();
  for (const doctor of input.department.doctors) {
    const countedHistory = currentGradeHistory(input, doctor, yearStart, slots);
    const episodes = new Set<string>();
    for (const call of countedHistory) {
      const slot = slots.get(call.slotId);
      const episode = slot && countsAsCall(slot) ? weekendEpisode(input, call.date) : undefined;
      if (episode) episodes.add(episode);
    }
    earlierWeekendEpisodes.set(doctor.id, episodes);
  }
  const weekendUnit = input.department.rules.fairness.weekendUnit ?? 'episodes';
  for (const call of result.calls) {
    const counts = expectedFairness.get(call.doctorId);
    const slot = slots.get(call.slotId);
    if (!counts || !slot) continue;
    counts.bySlot[slot.id] = (counts.bySlot[slot.id] ?? 0) + 1;
    if (!dateSet.has(call.date)) continue;
    if (!countsAsCall(slot)) continue;
    counts.total += 1;
    if (isHoliday(input, call.date)) counts.holiday += 1;
    if (isWeekend(input, call.date)) {
      if (weekendUnit === 'episodes') {
        const episode = weekendEpisode(input, call.date);
        if (episode && !earlierWeekendEpisodes.get(call.doctorId)?.has(episode)) counts.weekendEpisodes.add(episode);
      } else if (weekendUnit === 'days') {
        counts.weekendDates.add(call.date);
      } else {
        counts.weekendHours += shiftHours(input, slot, call.date);
      }
    }
  }

  for (const counts of expectedFairness.values()) {
    counts.weekend = weekendUnit === 'episodes'
      ? counts.weekendEpisodes.size
      : weekendUnit === 'days'
        ? counts.weekendDates.size
        : counts.weekendHours;
  }

  const fairnessByDoctor = new Map<string, AuditFairnessRow>();
  for (const row of result.fairness) {
    if (!doctors.has(row.doctorId)) issues.push(`fairness row names unknown Doctor ${row.doctorId}`);
    if (fairnessByDoctor.has(row.doctorId)) issues.push(`duplicate fairness row for Doctor ${row.doctorId}`);
    fairnessByDoctor.set(row.doctorId, row);
    const expected = expectedFairness.get(row.doctorId);
    if (!expected) continue;
    if (row.total !== expected.total) issues.push(`Doctor ${row.doctorId} fairness total ${row.total}, counted ${expected.total}`);
    if (row.weekend !== expected.weekend) issues.push(`Doctor ${row.doctorId} fairness weekend ${row.weekend}, counted ${expected.weekend}`);
    if (row.holiday !== expected.holiday) issues.push(`Doctor ${row.doctorId} fairness holiday ${row.holiday}, counted ${expected.holiday}`);
    const slotIds = new Set([...slots.keys(), ...Object.keys(row.bySlot), ...Object.keys(expected.bySlot)]);
    for (const slotId of slotIds) {
      const actual = row.bySlot[slotId] ?? 0;
      const counted = expected.bySlot[slotId] ?? 0;
      if (actual !== counted) issues.push(`Doctor ${row.doctorId} fairness bySlot ${slotId} is ${actual}, counted ${counted}`);
    }
  }
  for (const [doctorId, expected] of expectedFairness) {
    if ((expected.total > 0 || Object.keys(expected.bySlot).length > 0) && !fairnessByDoctor.has(doctorId)) {
      issues.push(`missing fairness row for Doctor ${doctorId} with generated Calls`);
    }
  }

  return issues;
}

function datesInMonth(month: string): string[] {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return [];
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return [];
  const count = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return Array.from({ length: count }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`);
}

function utcStartOfDay(date: string): number | undefined {
  const value = Date.parse(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(value) || new Date(value).toISOString().slice(0, 10) !== date) return undefined;
  return value;
}

function addUtcDays(date: string, days: number): string | undefined {
  const start = utcStartOfDay(date);
  return start === undefined ? undefined : new Date(start + days * DAY_MS).toISOString().slice(0, 10);
}

function trainingYearStart(month: string, startMonth: number): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const startYear = monthNumber! >= startMonth ? year! : year! - 1;
  return `${startYear}-${String(startMonth).padStart(2, '0')}-01`;
}

function currentGradeHistory(input: AuditInput, doctor: AuditDoctor, yearStart: string, slots: Map<string, AuditSlot>): AuditCall[] {
  const inYear = (input.history ?? []).filter(call => call.doctorId === doctor.id && call.date >= yearStart);
  let since = yearStart;
  for (const call of inYear) {
    const slot = slots.get(call.slotId);
    if (!slot || slot.gradeIds.includes(doctor.gradeId)) continue;
    const next = addUtcDays(call.date, 1);
    if (next && next > since) since = next;
  }
  return inYear.filter(call => call.date >= since);
}

function weekdayUtc(date: string): number | undefined {
  const start = utcStartOfDay(date);
  return start === undefined ? undefined : new Date(start).getUTCDay();
}

function isWeekend(input: AuditInput, date: string): boolean {
  const weekday = weekdayUtc(date);
  return weekday !== undefined && input.department.weekendDays.includes(weekday);
}

function isHoliday(input: AuditInput, date: string): boolean {
  return input.department.holidays.some(holiday => holiday.from <= date && date <= holiday.to);
}

function weekendEpisode(input: AuditInput, date: string): string | undefined {
  if (!isWeekend(input, date)) return undefined;
  let first = date;
  for (let steps = 0; steps < 7; steps++) {
    const previous = addUtcDays(first, -1);
    if (!previous || !isWeekend(input, previous)) return first;
    first = previous;
  }
  return undefined;
}

function countsAsCall(slot: AuditSlot): boolean {
  return slot.countsAsCall ?? !slot.nightFloat;
}

function shiftHours(input: AuditInput, slot: AuditSlot, date: string): number {
  const weekday = weekdayUtc(date);
  const selected = isHoliday(input, date)
    ? slot.hours.holiday ?? slot.hours.weekend ?? slot.hours.weekday
    : weekday !== undefined && input.department.weekendDays.includes(weekday)
      ? slot.hours.weekend ?? slot.hours.weekday
      : slot.hours.weekday;
  return selected.hours;
}

function slotDemand(input: AuditInput, slot: AuditSlot, date: string, weekday: number): number {
  if (slot.weekdays && !slot.weekdays.includes(weekday)) return 0;
  if (!slot.count) return 1;
  const holiday = input.department.holidays.some(item => item.from <= date && date <= item.to);
  if (holiday) return slot.count.holiday ?? slot.count.weekend ?? slot.count.weekday;
  if (input.department.weekendDays.includes(weekday)) return slot.count.weekend ?? slot.count.weekday;
  return slot.count.weekday;
}

function callInterval(call: AuditCall, slot: AuditSlot, input: AuditInput): CallInterval | undefined {
  const dayStart = utcStartOfDay(call.date);
  if (dayStart === undefined) return undefined;
  const weekday = new Date(dayStart).getUTCDay();
  const holiday = isHoliday(input, call.date);
  const hours = holiday
    ? slot.hours.holiday ?? slot.hours.weekend ?? slot.hours.weekday
    : input.department.weekendDays.includes(weekday)
      ? slot.hours.weekend ?? slot.hours.weekday
      : slot.hours.weekday;
  const match = /^(\d{2}):(\d{2})$/.exec(hours.start);
  if (!match || !Number.isFinite(hours.hours)) return undefined;
  const start = dayStart + (Number(match[1]) * 60 + Number(match[2])) * MINUTE_MS;
  const end = start + Math.round(hours.hours * 60) * MINUTE_MS;
  const postCallDate = end > dayStart + DAY_MS
    ? new Date(Math.floor((end - 1) / DAY_MS) * DAY_MS).toISOString().slice(0, 10)
    : undefined;
  return { call, start, end, postCallDate };
}

function cellKey(date: string, slotId: string): string {
  return JSON.stringify([date, slotId]);
}
