import { describe, expect, it } from 'vitest';
import { PACKS, applyRulePackSettings, rulePack, rulePackDiff } from '../src/packs';
import { defaultRuleSettings } from '../src/rules';
import { checkDepartment } from '../src/check';
import { checkPacksDefaultGolden } from './make-staffing-default-golden.mjs';
import { department, juniors, slot } from './helpers';

const ids = ['eu-wtd', 'eng-tcs', 'acgme-general', 'acgme-em'] as const;

describe('222a cited rule packs', () => {
  it('lists only the four scoped packs and resolves exact versions', () => {
    expect(PACKS.map(p => p.id)).toEqual(ids);
    for (const id of ids) expect(rulePack(id)).toBe(rulePack(id, 1));
    expect(() => rulePack('eu-wtd', 99)).toThrow('Unknown rule pack');
    expect(() => rulePack('saudi-scfhs' as typeof ids[number])).toThrow('Unknown rule pack');
  });
  it('pins the full data of each released version', () => {
    for (const pack of PACKS) expect(pack).toMatchSnapshot(`${pack.id}@${pack.version}`);
  });
  it('has unique provision ids, exclusive mappings and genuine permitted citations', () => {
    const refs = ['R01', 'R02', 'R03', 'R07', 'R08'];
    const keys = Object.keys(defaultRuleSettings());
    for (const pack of PACKS) {
      expect(pack.source.accessed).toBe('2026-10-12');
      expect(new Set(pack.provisions.map(p => p.id)).size).toBe(pack.provisions.length);
      for (const p of pack.provisions) {
        expect(Number(!!p.setting) + Number(!!p.notModelled)).toBe(1);
        expect(refs).toContain(p.citation.ref);
        expect(p.citation.title.length).toBeGreaterThan(0);
        expect(p.citation.url).toMatch(/^https:\/\//);
        expect(p.citation.accessed).toBe('2026-10-12');
        if (p.setting) {
          expect(keys).toContain(p.setting.rule);
          for (const key of Object.keys(p.setting.params)) expect(Object.keys(defaultRuleSettings()[p.setting.rule]).concat(['restHoursAfter', 'source'])).toContain(key);
          expect(p.setting.params).not.toHaveProperty('weight');
          if ('strength' in p.setting.params) expect(p.setting.params.strength).toBe(p.kind === 'recommendation' ? 'soft' : 'strict');
        }
      }
    }
    const eng = rulePack('eng-tcs');
    expect(eng.source.ref).toBe('R02');
    expect(eng.provisions.find(p => p.citation.ref === 'R03')!.citation).toMatchObject({ title: 'BMA rota checker', url: 'https://www.bma.org.uk/pay-and-contracts/working-hours/work-schedule/bma-rota-checker' });
  });
  it('uses N2: strict overnight recovery 14 h and soft general rest 8 h', () => {
    const rules = applyRulePackSettings(defaultRuleSettings(), rulePack('acgme-general'));
    expect(rules.noQuickReturn).toEqual({ strength: 'strict', weight: 300, hours: 14 });
    expect(rules.minRest).toEqual({ strength: 'soft', weight: 300, hours: 8 });
    expect(rules.weeklyHours).toEqual({ strength: 'strict', weight: 1, maxAverage: 80, windowDays: 28 });
  });
  it.each(ids)('%s changes exactly the confirmed named parameters of a serialized department', id => {
    const original = department({ doctors: juniors(1), slots: [slot('day', ['junior'], { hours: { weekday: { start: '07:00', hours: 8 } } })] });
    const before = JSON.stringify(original);
    const pack = rulePack(id);
    const applied = { ...original, rules: applyRulePackSettings(original.rules, pack) };
    expect(JSON.stringify(original)).toBe(before);
    expect({ ...applied, rules: original.rules }).toEqual(original);
    const layers = pack.base ? [rulePack(pack.base), pack] : [pack];
    const expected = structuredClone(original.rules);
    for (const layer of layers) for (const p of layer.provisions) {
      if (p.setting && !p.unconfirmed && !p.conditional) Object.assign(expected[p.setting.rule], p.setting.params);
    }
    expect(applied.rules).toEqual(expected);
    for (const key of Object.keys(original.rules) as (keyof typeof original.rules)[]) {
      const old = original.rules[key];
      expect(Object.keys(applied.rules[key])).toEqual(expect.arrayContaining(Object.keys(old)));
      if ('weight' in old) expect(applied.rules[key]).toHaveProperty('weight', old.weight);
    }
    expect(applyRulePackSettings(applied.rules, pack)).toEqual(applied.rules);
    expect(rulePackDiff(applied.rules, pack).filter(row => row.rowKind === 'setting' && row.status !== 'overridden').every(row => row.status === 'alreadySet')).toBe(true);
    expect(checkDepartment({ ...applied, rules: applied.rules })).toEqual([]);
  });
  it('preserves custom weights, unrelated fields and unconfirmed/conditional values', () => {
    const rules = defaultRuleSettings();
    rules.maxConsecutiveLongShifts.weight = 123;
    rules.weeklyHours = { strength: 'soft', weight: 87, maxAverage: 91, windowDays: 21 };
    rules.maxCallsPerMonth.default = 6;
    rules.minRest.hours = 27;
    const before = structuredClone(rules);
    const result = applyRulePackSettings(rules, rulePack('eng-tcs'));
    expect(result.maxConsecutiveLongShifts).toEqual({ strength: 'strict', weight: 123, max: 4, longShiftHours: 10, restHoursAfter: 48 });
    expect(result.maxConsecutiveDays).toEqual({ strength: 'strict', weight: 300, max: 7, restHoursAfter: 48 });
    expect(result.weeklyHours).toEqual(before.weeklyHours);
    expect(result.maxCallsPerMonth).toEqual(before.maxCallsPerMonth);
    expect(result.minRest.hours).toBe(11);
    expect(rules).toEqual(before);
    expect(rulePackDiff(rules, rulePack('eng-tcs')).map(r => r.rowKind)).toEqual(expect.arrayContaining(['setting', 'notModelled', 'unconfirmed', 'conditional']));
    expect(applyRulePackSettings(rules, rulePack('eu-wtd')).weeklyHours).toEqual(before.weeklyHours);
  });
  it('layers EM over general in one diff/apply while retaining the unconfirmed rest value', () => {
    const rules = defaultRuleSettings();
    rules.minRest.hours = 19;
    const rows = rulePackDiff(rules, rulePack('acgme-em'));
    expect(new Set(rows.map(r => r.packId))).toEqual(new Set(['acgme-general', 'acgme-em']));
    expect(rows.filter(r => r.rule === 'maxContinuousHours').map(r => r.packValue)).toEqual([{ hours: 24, source: 'ACGME CPR 2026 [R07]' }, { hours: 12, source: 'ACGME EM 2026 §6.17 [R08]' }]);
    const result = applyRulePackSettings(rules, rulePack('acgme-em'));
    expect(result.maxContinuousHours.hours).toBe(12);
    expect(result.minRest).toEqual({ strength: 'soft', weight: 300, hours: 8 });
    expect(result.dayOffPer7.mode).toBe('each-7');
    expect(result.rollingHours).toEqual({ strength: 'strict', weight: 300, max: 72, windowHours: 168 });
    expect(result.callGap.minDays).toBe(3);
    expect(result.noQuickReturn.hours).toBe(14);
  });
  it('keeps the pre-engine packs capture bytes, validation and three LP hashes', async () => {
    await checkPacksDefaultGolden();
  });
});
