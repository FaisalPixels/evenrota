/** Released rule-setting data. Source labels are distinct from immutable pack versions.
 * No pack applies itself. No weights, document fields, UI or solver dependencies.
 */
import type { RuleSettings } from './types';

export type PackCitationRef = 'R01' | 'R02' | 'R03' | 'R07' | 'R08';
export interface PackCitation {
  ref: PackCitationRef;
  title: string;
  url: string;
  accessed: '2026-10-12';
  locator?: string;
}
type PackSetting = { [K in keyof RuleSettings]: {
  rule: K;
  params: Partial<Omit<RuleSettings[K], 'weight'>>;
} }[keyof RuleSettings];
export interface RulePackProvision {
  id: string;
  text: string;
  kind: 'law' | 'contract' | 'recommendation';
  citation: PackCitation;
  setting?: PackSetting;
  notModelled?: string;
  note?: string;
  unconfirmed?: { param: string; reason: string };
  conditional?: boolean;
}
export interface RulePack {
  id: 'eu-wtd' | 'eng-tcs' | 'acgme-general' | 'acgme-em';
  version: number;
  published: string;
  jurisdiction: string;
  scope: string;
  effective: { from: string; to?: string };
  base?: 'acgme-general';
  source: PackCitation & { ref: Exclude<PackCitationRef, 'R03'> };
  provisions: RulePackProvision[];
}
const sources = {
  R01: { ref: 'R01', title: 'European Commission: Working Time Directive', url: 'https://employment-social-affairs.ec.europa.eu/policies-and-activities/rights-work/labour-law/working-conditions/working-time-directive_en', accessed: '2026-10-12' },
  R02: { ref: 'R02', title: 'NHS doctors/dentists in training TCS, version 14, June 2026', url: 'https://www.nhsemployers.org/system/files/2026-06/Doctors-dentists-in-training-2016-TCS-version-14-June-2026.pdf', accessed: '2026-10-12' },
  R03: { ref: 'R03', title: 'BMA rota checker', url: 'https://www.bma.org.uk/pay-and-contracts/working-hours/work-schedule/bma-rota-checker', accessed: '2026-10-12' },
  R07: { ref: 'R07', title: 'ACGME Common Program Requirements, residency, July 2026 with FAQs', url: 'https://www.acgme.org/globalassets/pfassets/programrequirements/2026-prs/cprresidency_2026.pdf', accessed: '2026-10-12' },
  R08: { ref: 'R08', title: 'ACGME Emergency Medicine requirements, July 2026 with FAQs', url: 'https://www.acgme.org/globalassets/pfassets/programrequirements/2026-prs/110_emergencymedicine_2026.pdf', accessed: '2026-10-12' },
} as const;
const eu = sources.R01;
const eng = { ...sources.R02, locator: 'Schedule 3' };
const general = sources.R07;
const em = { ...sources.R08, locator: '§6.17; FAQs pp 81–82' };
const windowUnknown = { param: 'windowDays', reason: 'The averaging window is not published in the supplied research; confirm with your contract.' };

/** Effective dates are this pack-data release, not invented legal commencement dates.
 * Published retains the source version. New versions append new entries; never edit v1.
 */
export const PACKS: RulePack[] = [
  {
    id: 'eu-wtd', version: 1, published: 'Working Time Directive', jurisdiction: 'EU member states (national implementation varies)', scope: 'Employed doctors; not automatically any NHS or Saudi contract', effective: { from: '2026-10-12' }, source: eu,
    provisions: [
      { id: 'eu-weekly-48', text: 'Average 48 h/week including overtime', kind: 'law', citation: eu, setting: { rule: 'weeklyHours', params: { strength: 'strict', maxAverage: 48 } }, unconfirmed: windowUnknown },
      { id: 'eu-rest-11', text: 'Normally 11 continuous hours daily rest', kind: 'law', citation: eu, setting: { rule: 'minRest', params: { strength: 'strict', hours: 11 } }, note: 'Symmetric all-pairs clock rest between rostered Calls.' },
      { id: 'eu-weekly-rest', text: 'Weekly 24 h rest in addition to daily rest', kind: 'law', citation: eu, setting: { rule: 'dayOffPer7', params: { strength: 'strict', mode: 'each-7' } }, note: 'Date-based approximation: one Call-free date in each 7, excluding Post-call dates (ruling A). The uninterrupted 24 h plus daily rest formulation is not modelled.' },
      { id: 'eu-breaks', text: 'Break when working more than 6 h', kind: 'law', citation: eu, notModelled: 'Intra-shift breaks have no rule.' },
      { id: 'eu-leave', text: 'At least 4 weeks paid annual leave', kind: 'law', citation: eu, notModelled: 'Leave entitlements are department data, not a rule; packs set rules only.' },
      { id: 'eu-night-limits', text: 'Night-work limits', kind: 'law', citation: eu, notModelled: 'The research publishes no general night-work number; confirm with your contract.' },
    ],
  },
  {
    id: 'eng-tcs', version: 1, published: 'v14, June 2026', jurisdiction: 'England', scope: 'Doctors and dentists in training on the 2016 TCS', effective: { from: '2026-10-12' }, source: sources.R02,
    provisions: [
      { id: 'eng-weekly-48', text: 'Normally 48 h average', kind: 'contract', citation: eng, setting: { rule: 'weeklyHours', params: { strength: 'strict', maxAverage: 48 } }, unconfirmed: windowUnknown },
      { id: 'eng-rolling-72', text: '72 h in any rolling 168 h', kind: 'contract', citation: eng, setting: { rule: 'rollingHours', params: { strength: 'strict', max: 72, windowHours: 168 } }, note: 'Counts rostered Call hours; external work is not modelled.' },
      { id: 'eng-shift-13', text: '13 h maximum shift', kind: 'contract', citation: eng, setting: { rule: 'maxContinuousHours', params: { hours: 13, source: 'England TCS v14 [R02]' } }, note: 'The shared continuous-duty number; the companion maximum-shift-length provision enables its rule.' },
      { id: 'eng-shift-strength', text: '13 h maximum shift', kind: 'contract', citation: eng, setting: { rule: 'maxShiftLength', params: { strength: 'strict' } }, note: 'Enables the shared 13 h number above. Strict is a preference under cover dominance, not enforcement.' },
      { id: 'eng-rest-11', text: '11 h rest', kind: 'contract', citation: eng, setting: { rule: 'minRest', params: { strength: 'strict', hours: 11 } } },
      { id: 'eng-nights-4', text: 'Maximum 4 consecutive nights, then 46 h rest, even after a single night', kind: 'contract', citation: eng, setting: { rule: 'maxConsecutiveNights', params: { strength: 'strict', max: 4, restHoursAfter: 46 } } },
      { id: 'eng-long-4', text: '4 long shifts (>10 h) then 48 h', kind: 'contract', citation: eng, setting: { rule: 'maxConsecutiveLongShifts', params: { strength: 'strict', max: 4, longShiftHours: 10, restHoursAfter: 48 } }, note: 'Recovery begins after the last long shift of a consecutive start-date run that reached the configured maximum.' },
      { id: 'eng-days-7', text: '7 consecutive working days then 48 h', kind: 'contract', citation: eng, setting: { rule: 'maxConsecutiveDays', params: { strength: 'strict', max: 7, restHoursAfter: 48 } }, note: 'Recovery begins after the last Call of a consecutive start-date run that reached the configured maximum.' },
      { id: 'eng-exception-long-5', text: 'Locally agreed exceptions: 5 long shifts, with conditions', kind: 'contract', citation: eng, setting: { rule: 'maxConsecutiveLongShifts', params: { strength: 'strict', max: 5 } }, conditional: true, note: 'A local agreement and manual edit, never applied by the pack.' },
      { id: 'eng-exception-days-8', text: 'Locally agreed exceptions: 8 days, with conditions', kind: 'contract', citation: eng, setting: { rule: 'maxConsecutiveDays', params: { strength: 'strict', max: 8 } }, conditional: true, note: 'A local agreement and manual edit, never applied by the pack.' },
      { id: 'eng-weekends', text: 'Aim ≤1:3 weekends; approved exceptions ≤1:2', kind: 'recommendation', citation: eng, notModelled: 'A period frequency, not a monthly cap; cycle rhythm and fairness are later plans 219/221.' },
      { id: 'eng-non-resident', text: 'Non-resident call may span 24 h; expected rest 8 h total including 5 continuous overnight hours; distinct next-working-day and disrupted-rest responses', kind: 'contract', citation: eng, notModelled: 'No rule expresses intra-availability rest expectations or disrupted-rest responses. Presence and home factors remain department choices (220); packs never set them.' },
      { id: 'eng-notice', text: '8-week work-schedule / 6-week duty-roster notice (BMA)', kind: 'recommendation', citation: sources.R03, notModelled: 'Publication workflow, not a rule.' },
    ],
  },
  {
    id: 'acgme-general', version: 1, published: 'Residency, July 2026', jurisdiction: 'US accredited programs', scope: 'Residents; not attending employment rules', effective: { from: '2026-10-12' }, source: general,
    provisions: [
      { id: 'acgme-weekly-80', text: '80 h/week averaged over 4 weeks, including moonlighting and clinical work at home', kind: 'contract', citation: general, setting: { rule: 'weeklyHours', params: { strength: 'strict', maxAverage: 80, windowDays: 28 } }, note: 'Counts rostered Calls. External, moonlighting and clinical work at home are not modelled; averaging is within the applicable rotation.' },
      { id: 'acgme-shift-24', text: 'Scheduled continuous clinical assignments ≤24 h (+≤4 h transition/education without new patient care)', kind: 'contract', citation: general, setting: { rule: 'maxContinuousHours', params: { hours: 24, source: 'ACGME CPR 2026 [R07]' } }, note: 'The +4 h education/transition extension is not modelled.' },
      { id: 'acgme-shift-strength', text: 'Scheduled continuous clinical assignments ≤24 h', kind: 'contract', citation: general, setting: { rule: 'maxShiftLength', params: { strength: 'strict' } }, note: 'Enables the shared 24 h number above. Strict is a preference under cover dominance, not enforcement.' },
      { id: 'acgme-recovery-14', text: '14 h off after 24 h in-house', kind: 'contract', citation: general, setting: { rule: 'noQuickReturn', params: { strength: 'strict', hours: 14 } }, note: 'Applies after any overnight Call to a non-overnight Call, not only after a 24 h in-house Call (N2).' },
      { id: 'acgme-free-day', text: '1 day free in 7, averaged over 4 weeks', kind: 'contract', citation: general, setting: { rule: 'dayOffPer7', params: { strength: 'strict', mode: 'average-28' } }, note: 'Date-based approximation: four free dates in each 28, excluding Call and Post-call occupancy (rulings A/F).' },
      { id: 'acgme-third-night', text: 'In-house call no more frequently than every third night, averaged over 4 weeks', kind: 'contract', citation: general, setting: { rule: 'callGap', params: { strength: 'strict', minDays: 3 } }, note: 'Per-pair calendar spacing for counting Calls: the strict, non-averaged form. Four-week averaging is not modelled.' },
      { id: 'acgme-rest-8', text: '8 h between scheduled periods (a should)', kind: 'recommendation', citation: general, setting: { rule: 'minRest', params: { strength: 'soft', hours: 8 } }, note: 'A recommendation, distinct from strict overnight recovery (N2).' },
    ],
  },
  {
    id: 'acgme-em', version: 1, published: 'Emergency Medicine, July 2026', jurisdiction: 'US accredited EM programs', scope: 'EM residents while in the ED; layers on general residency requirements', effective: { from: '2026-10-12' }, base: 'acgme-general', source: sources.R08,
    provisions: [
      { id: 'em-shift-12', text: '≤12 h continuous scheduled clinical hours', kind: 'contract', citation: em, setting: { rule: 'maxContinuousHours', params: { hours: 12, source: 'ACGME EM 2026 §6.17 [R08]' } }, note: 'Overrides the general pack\'s 24 h number.' },
      { id: 'em-shift-strength', text: '≤12 h continuous scheduled clinical hours', kind: 'contract', citation: em, setting: { rule: 'maxShiftLength', params: { strength: 'strict' } } },
      { id: 'em-equivalent-rest', text: 'Equivalent scheduled time off between work periods', kind: 'contract', citation: em, setting: { rule: 'minRest', params: {} }, unconfirmed: { param: 'hours', reason: 'Equivalent publishes no fixed number in the supplied research; confirm with your program.' } },
      { id: 'em-weekly-total', text: '≤60 h scheduled patient-care / ≤72 h total per week', kind: 'contract', citation: em, setting: { rule: 'rollingHours', params: { strength: 'strict', max: 72, windowHours: 168 } }, note: 'Counts rostered Call hours. The ≤60 h patient-care-only distinction is not modelled.' },
      { id: 'em-free-day', text: 'One continuous 24 h free in each 7-day period, no averaging', kind: 'contract', citation: em, setting: { rule: 'dayOffPer7', params: { strength: 'strict', mode: 'each-7' } }, note: 'Date-based approximation of a continuous 24 h window, excluding Call and Post-call occupancy (ruling A).' },
    ],
  },
];

export function rulePack(id: RulePack['id'], version?: number): RulePack {
  const found = PACKS.filter(p => p.id === id && (version === undefined || p.version === version)).sort((a, b) => b.version - a.version)[0];
  if (!found) throw new Error(`Unknown rule pack: ${id}${version === undefined ? '' : `@${version}`}`);
  return found;
}
function layers(pack: RulePack): RulePack[] {
  // v1 overlays pin their v1 base; a new overlay version must release its own base version.
  return pack.base ? [rulePack(pack.base, pack.version), pack] : [pack];
}
function applies(p: RulePackProvision): p is RulePackProvision & { setting: PackSetting } {
  return !!p.setting && !p.unconfirmed && !p.conditional;
}
export function applyRulePackSettings(current: RuleSettings, pack: RulePack): RuleSettings {
  const next = { ...current };
  for (const layer of layers(pack)) for (const p of layer.provisions) {
    if (!applies(p)) continue;
    const { rule, params } = p.setting;
    if ('weight' in params) throw new Error('Rule packs cannot set weights');
    Object.assign(next, { [rule]: { ...next[rule], ...params } });
  }
  return next;
}
export interface PackDiffRow {
  packId: RulePack['id'];
  version: number;
  provisionId: string;
  label: string;
  kind: RulePackProvision['kind'];
  citation: PackCitation;
  note?: string;
  rowKind: 'setting' | 'notModelled' | 'unconfirmed' | 'conditional';
  rule?: keyof RuleSettings;
  currentValue?: object;
  packValue?: object;
  status?: 'changed' | 'alreadySet' | 'overridden';
  reason?: string;
}
export function rulePackDiff(current: RuleSettings, pack: RulePack): PackDiffRow[] {
  const final = applyRulePackSettings(current, pack);
  return layers(pack).flatMap(layer => layer.provisions.map(p => {
    const row: PackDiffRow = { packId: layer.id, version: layer.version, provisionId: p.id, label: p.text, kind: p.kind, citation: { ...p.citation }, rowKind: 'setting', ...(p.note ? { note: p.note } : {}) };
    if (p.setting) {
      row.rule = p.setting.rule;
      row.packValue = { ...p.setting.params };
      row.currentValue = Object.fromEntries(Object.keys(p.setting.params).map(key => [key, (current[p.setting!.rule] as unknown as Record<string, unknown> | undefined)?.[key]]));
    }
    if (p.conditional) return { ...row, rowKind: 'conditional', reason: p.note } as PackDiffRow;
    if (p.unconfirmed) return { ...row, rowKind: 'unconfirmed', reason: p.unconfirmed.reason } as PackDiffRow;
    if (p.notModelled) return { ...row, rowKind: 'notModelled', reason: p.notModelled } as PackDiffRow;
    if (p.setting) {
      const target = final[p.setting.rule] as unknown as Record<string, unknown>;
      const overridden = Object.entries(p.setting.params).some(([k, value]) => JSON.stringify(target[k]) !== JSON.stringify(value));
      const equal = JSON.stringify(row.currentValue) === JSON.stringify(row.packValue);
      row.status = overridden ? 'overridden' : equal ? 'alreadySet' : 'changed';
    }
    return row;
  }));
}
