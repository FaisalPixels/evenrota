/**
 * The rule catalogue: every rule the engine knows, its default strength and
 * weight, and a one-line description for the app's help text. Presets start
 * from these defaults and change what they need.
 */
import type { RuleId, RuleSettings, Strength } from './types';

export interface RuleInfo {
  id: RuleId;
  title: string;
  description: string;
  /** Structural rules are always Hard and cannot be switched off. */
  structural: boolean;
}

export const RULES: Record<RuleId, RuleInfo> = {
  maxConsecutiveNights: { id: 'maxConsecutiveNights', title: 'Maximum consecutive nights', description: 'Limit consecutive overnight Calls and require recovery after the last night of a run.', structural: false },
  maxConsecutiveLongShifts: { id: 'maxConsecutiveLongShifts', title: 'Maximum consecutive long shifts', description: 'Limit consecutive Calls longer than the configured threshold, with optional recovery after a run reaching the configured maximum.', structural: false },
  maxConsecutiveDays: { id: 'maxConsecutiveDays', title: 'Maximum consecutive working days', description: 'Limit consecutive dates with a Call in any Slot, with optional recovery after a run reaching the configured maximum.', structural: false },
  noQuickReturn: { id: 'noQuickReturn', title: 'No quick return', description: 'Require rest between an overnight Call and a later non-overnight Call.', structural: false },
  postCallOff: { id: 'postCallOff', title: 'Post-call off', description: 'Keep the Post-call Day free of other Calls.', structural: false },
  rollingHours: { id: 'rollingHours', title: 'Rolling hours', description: 'Limit total Call hours in every sliding window.', structural: false },
  dayOffPer7: { id: 'dayOffPer7', title: 'Days off per seven', description: 'Keep dates free of Calls and the previous night’s Post-call date in each sliding window.', structural: false },
  maxShiftLength: { id: 'maxShiftLength', title: 'Maximum shift length', description: 'Limit each Call using the continuous-duty hours setting.', structural: false },

  uncovered: {
    id: 'uncovered',
    title: 'Empty Slot',
    description: 'Every Slot that runs on a date needs its requested number of distinct doctors. Filling requested places comes before every other rule.',
    structural: true,
  },
  leave: { id: 'leave', title: 'On leave', description: 'Nobody is on call during Leave.', structural: true },
  dayOff: {
    id: 'dayOff',
    title: 'Approved day off',
    description: 'An approved Day-off Request is never overridden.',
    structural: true,
  },
  grade: {
    id: 'grade',
    title: 'Grade not allowed',
    description: 'Only the Grades listed on a Slot may fill it.',
    structural: true,
  },
  excludedSlot: {
    id: 'excludedSlot',
    title: 'Slot excluded',
    description: 'A doctor’s Exception can exclude Slots they never fill.',
    structural: true,
  },
  blockedWeekday: {
    id: 'blockedWeekday',
    title: 'Blocked weekday',
    description: 'A doctor’s Exception can block weekdays they are never on call.',
    structural: true,
  },
  inactive: {
    id: 'inactive',
    title: 'Not in the department',
    description: 'Doctors are only on call between the dates they are in the department.',
    structural: true,
  },
  doubleBooked: {
    id: 'doubleBooked',
    title: 'Double booked',
    description: 'One Call per person per day; no repeated doctor Call or excess over a Slot’s staffing capacity.',
    structural: true,
  },
  overlap: {
    id: 'overlap',
    title: 'Overlapping Calls',
    description: 'Nobody can hold two Calls whose hours overlap.',
    structural: true,
  },
  slotNotRunning: {
    id: 'slotNotRunning',
    title: 'Slot not running',
    description: 'A Call was placed on a day the Slot does not run.',
    structural: true,
  },
  orDay: {
    id: 'orDay',
    title: 'OR Day',
    description: 'A resident is not on call, or Post-call, on their consultant’s OR Day.',
    structural: false,
  },
  academicDay: {
    id: 'academicDay',
    title: 'Academic Day',
    description: 'Released residents are not on call during the Academic Day session.',
    structural: false,
  },
  academicPostCall: {
    id: 'academicPostCall',
    title: 'Post-call on the Academic Day',
    description: 'Released residents are not Post-call on the Academic Day.',
    structural: false,
  },
  callGap: {
    id: 'callGap',
    title: 'Call Gap',
    description: 'Calls by the same person are at least the minimum number of days apart.',
    structural: false,
  },
  maxCallsPerMonth: {
    id: 'maxCallsPerMonth',
    title: 'Maximum Calls per month',
    description: 'Nobody exceeds their monthly Call limit.',
    structural: false,
  },
  maxWeekendsPerMonth: {
    id: 'maxWeekendsPerMonth',
    title: 'Maximum weekends per month',
    description: 'Nobody is on call on more weekends than the monthly limit.',
    structural: false,
  },
  minRest: {
    id: 'minRest',
    title: 'Minimum rest',
    description: 'There is at least the minimum rest between the end of one shift and the start of the next.',
    structural: false,
  },
  cycleBlock: { id: 'cycleBlock', title: 'Cycle Block', description: 'Keep the same doctors throughout each anchored on-segment.', structural: false },
  cycleRest: { id: 'cycleRest', title: 'Cycle rest', description: 'Keep a segment holder free of all other Calls during the following off days.', structural: false },
  cycleRhythm: { id: 'cycleRhythm', title: 'Cycle rhythm', description: 'Return to the same line in the next repetition of the template.', structural: false },
  nightFloatBlock: {
    id: 'nightFloatBlock',
    title: 'Night Float Block',
    description: 'One doctor holds every night of a Night Float Block.',
    structural: false,
  },
  nightFloatRest: {
    id: 'nightFloatRest',
    title: 'Rest around Night Float',
    description: 'No other Calls in the rest days before and after a Night Float Block.',
    structural: false,
  },
  clinicPostCall: {
    id: 'clinicPostCall',
    title: 'Post-call into clinic',
    description: 'A resident is not Post-call on a day with their afternoon OPD Session.',
    structural: false,
  },
  preferences: {
    id: 'preferences',
    title: 'Preferences',
    description: 'Doctors’ wishes to be on or off call on particular days.',
    structural: false,
  },
  weekendBlock: {
    id: 'weekendBlock',
    title: 'Weekend Block',
    description: 'The same person covers every weekend day of a weekend in this Slot.',
    structural: false,
  },
  fallbackGrade: {
    id: 'fallbackGrade',
    title: 'Fallback Grade',
    description: 'A Slot is filled from a Grade later in its list of preferred Grades.',
    structural: false,
  },
  balance: {
    id: 'balance',
    title: 'Balance across Slots',
    description: 'Each doctor’s Calls are shared evenly across Slots in the same balance group, e.g. Ward and ER.',
    structural: false,
  },
  holidayEquity: {
    id: 'holidayEquity',
    title: 'Holiday equity',
    description: 'Whoever worked a Holiday last year is preferred off it this year.',
    structural: false,
  },
  weeklyHours: {
    id: 'weeklyHours',
    title: 'Average weekly hours',
    description: 'Average hours per week over the window stay under the limit.',
    structural: false,
  },
  spacing: {
    id: 'spacing',
    title: 'Spread Calls out',
    description: 'Calls are preferably further apart than the minimum Call Gap.',
    structural: false,
  },
};

/** Default rule settings before any Preset. Strict weights order which rule gives way first. */
export function defaultRuleSettings(): RuleSettings {
  return {
    maxConsecutiveNights: { strength: 'off', weight: 300, max: 4, restHoursAfter: 46 },
    maxConsecutiveLongShifts: { strength: 'off', weight: 300, max: 4, longShiftHours: 10 },
    maxConsecutiveDays: { strength: 'off', weight: 300, max: 7 },
    noQuickReturn: { strength: 'off', weight: 300, hours: 16 },
    postCallOff: { strength: 'off', weight: 300 },
    rollingHours: { strength: 'off', weight: 300, max: 72, windowHours: 168 },
    dayOffPer7: { strength: 'off', weight: 300, mode: 'each-7' },
    maxShiftLength: { strength: 'off', weight: 300 },

    orDay: { strength: 'strict', weight: 1000 },
    academicDay: { strength: 'strict', weight: 400 },
    academicPostCall: { strength: 'strict', weight: 400 },
    nightFloatBlock: { strength: 'strict', weight: 300 },
    cycleBlock: { strength: 'strict', weight: 300 },
    cycleRest: { strength: 'strict', weight: 300 },
    cycleRhythm: { strength: 'soft', weight: 60 },
    nightFloatRest: { strength: 'strict', weight: 300 },
    minRest: { strength: 'strict', weight: 300, hours: 8 },
    callGap: { strength: 'strict', weight: 200, minDays: 3 },
    maxCallsPerMonth: { strength: 'strict', weight: 150 },
    maxWeekendsPerMonth: { strength: 'strict', weight: 150 },
    clinicPostCall: { strength: 'strict', weight: 10, parts: ['pm'] },
    maxContinuousHours: { hours: 30 },
    fairness: { strength: 'soft', carryOver: false, total: 10, weekend: 15, holiday: 15 },
    balance: { strength: 'soft', weight: 5 },
    preferences: { strength: 'soft', weight: 8 },
    weekendBlock: { strength: 'soft', weight: 6 },
    fallbackGrade: { strength: 'soft', weight: 20 },
    holidayEquity: { strength: 'soft', weight: 10 },
    weeklyHours: { strength: 'soft', weight: 1, maxAverage: 80, windowDays: 28 },
    spacing: { strength: 'soft', weight: 2, preferredGapDays: 4 },
  };
}

export type ConfigurableRuleId = Exclude<
  keyof RuleSettings,
  'maxContinuousHours' | 'fairness'
>;

export function ruleStrength(settings: RuleSettings, id: RuleId): Strength {
  if (RULES[id].structural) return 'hard';
  const s = (settings as unknown as Record<string, { strength?: Strength } | undefined>)[id];
  return s?.strength ?? (isCycleRule(id) ? DEFAULT_SETTINGS[id].strength : 'off');
}

export function ruleWeight(settings: RuleSettings, id: RuleId): number {
  if (RULES[id].structural) return 0;
  const s = (settings as unknown as Record<string, { weight?: number } | undefined>)[id];
  return s?.weight ?? (isCycleRule(id) ? DEFAULT_SETTINGS[id].weight : 0);
}

/** Older documents omit newly introduced rules. Reading never patches their stored settings. */
export function ruleSetting<K extends keyof RuleSettings>(settings: RuleSettings, id: K): RuleSettings[K] {
  return settings[id] ?? DEFAULT_SETTINGS[id];
}

const DEFAULT_SETTINGS = /* @__PURE__ */ defaultRuleSettings();

function isCycleRule(id: RuleId): id is 'cycleBlock' | 'cycleRest' | 'cycleRhythm' {
  return id === 'cycleBlock' || id === 'cycleRest' || id === 'cycleRhythm';
}

/** Fairness is one Soft group; new measures have no separate rule strength or hidden default. */
export const FAIRNESS_MEASURE_INFO = {
  total: 'Counting Calls (or configured total-only cycle blocks)',
  weekend: 'Worked weekend episodes, days or shift hours; episodes by default',
  holiday: 'Counting Calls on Holidays',
  night: 'Counting overnight Calls',
  lateFinish: 'Counting Calls ending at or after the department clock threshold',
  home: 'Counting home Calls via Slot presence',
  backup: 'Counting backup and escalation Calls via Slot tier',
} as const;
