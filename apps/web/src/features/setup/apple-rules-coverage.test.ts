import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { RULES } from '@rota/engine';

it('216b ruling B: every non-structural RULES id is in the actual Apple row groups', () => {
  const swift = readFileSync('../../apple/Evenrota/Setup/RulesStepView.swift', 'utf8');
  const groups = swift.slice(swift.indexOf('let groups:'), swift.indexOf('private var catalogued'));
  const rows = [...groups.matchAll(/"([a-zA-Z0-9]+)"/g)].map(m => m[1]);
  const expected = Object.values(RULES).filter(r => !r.structural).map(r => r.id);
  for (const id of expected) expect(rows, `Apple row missing ${id}`).toContain(id);
  expect(rows.filter(id => expected.includes(id as typeof expected[number]))).toHaveLength(expected.length);
});
