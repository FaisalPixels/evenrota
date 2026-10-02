import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Pins every computed design token (plan 201). The snapshot was taken from
 * the hand-written tokens before `design/tokens.json` existed, so moving the
 * tokens into the generator must not change a single computed value.
 *
 * To re-take it on purpose: `UPDATE_TOKEN_SNAPSHOT=1 npm run e2e -w @rota/web -- tokens.spec.ts`.
 */

const SNAPSHOT = new URL('./fixtures/token-snapshot.json', import.meta.url);
const PREFIXES = ['--color-', '--shadow-', '--font-', '--animate-', '--radius', '--spacing', '--text-'];

type Tokens = Record<string, string>;

async function readTokens(page: Page, prefixes: string[]): Promise<Tokens> {
  return page.evaluate((prefixes) => {
    const names = new Set<string>();
    // Custom properties are not enumerable on a computed style, so collect
    // their names from every :root rule, including those inside @media.
    const visit = (rules: CSSRuleList): void => {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSStyleRule) {
          for (const name of Array.from(rule.style)) if (name.startsWith('--')) names.add(name);
        }
        if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) visit((rule as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of Array.from(document.styleSheets)) visit(sheet.cssRules);

    const root = getComputedStyle(document.documentElement);
    const body = getComputedStyle(document.body);
    const out: Record<string, string> = {};
    for (const name of [...names].sort()) {
      if (prefixes.some((p) => name.startsWith(p))) out[name] = root.getPropertyValue(name).trim();
    }
    out['body background-color'] = body.backgroundColor;
    out['body color'] = body.color;
    return out;
  }, prefixes);
}

test('every computed design token matches the committed snapshot, in light and dark', async ({ page, browserName }) => {
  await page.goto('/');
  const current: Record<string, Tokens> = {};
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    current[colorScheme] = await readTokens(page, PREFIXES);
  }

  if (process.env.UPDATE_TOKEN_SNAPSHOT === '1') {
    test.skip(browserName !== 'chromium', 'the snapshot is written once, from Chromium');
    writeFileSync(SNAPSHOT, `${JSON.stringify(current, null, 2)}\n`);
    return;
  }

  const expected = JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as Record<string, Tokens>;
  expect(current).toEqual(expected);
});
