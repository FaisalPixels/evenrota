import { useState } from 'react';
import type { RuleSettings } from '@rota/engine';
import { PACKS, rulePack, rulePackDiff } from '@rota/engine';
import type { PackDiffRow, RulePack } from '@rota/engine';
import { t } from '../../i18n';
import type { DepartmentRecord } from '../../state/types';
import { Badge, Button, Card, Dialog, Table } from '../../ui';
import { applyRulePack } from './ops';
import { webOpDeps } from './opDeps';
import { ruleTitle, type RowId } from './RulesStep';
import { useDepartmentEditor } from './useDepartment';

function packName(id: RulePack['id']): string {
  return t(`setup.rules.pack.name.${id}` as const);
}

function packEntry(id: RulePack['id'], version: number): RulePack {
  return PACKS.find((p) => p.id === id && p.version === version) ?? rulePack(id);
}

function formatValue(value: object | undefined): string {
  if (!value) return '—';
  const entries = Object.entries(value);
  if (entries.length === 0) return '—';
  return entries.map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(', ');
}

function KindBadge({ kind }: { kind: PackDiffRow['kind'] }) {
  // Neutral by design: the strength-coloured badges fail AA contrast at this
  // size, and the kind words carry the meaning on their own.
  return <Badge variant="muted">{t(`setup.rules.pack.kind.${kind}` as const)}</Badge>;
}

function Citation({ row }: { row: Pick<PackDiffRow, 'citation'> }) {
  return (
    <a href={row.citation.url} target="_blank" rel="noreferrer" className="inline-flex items-center text-accent underline pointer-coarse:min-h-11 pointer-coarse:py-3.5">
      {row.citation.locator ? `${row.citation.title} (${row.citation.locator})` : row.citation.title}
    </a>
  );
}

function PreviewDialog({ pack, onClose }: { pack: RulePack; onClose(): void }) {
  const { dept, updateRecord } = useDepartmentEditor();
  if (!dept) return null;
  const rows = rulePackDiff(dept.rules, pack);
  const settings = rows.filter((r) => r.rowKind === 'setting');
  const skipped = rows.filter((r) => r.rowKind !== 'setting');
  const byRule = new Map<keyof RuleSettings, PackDiffRow[]>();
  for (const row of settings) {
    if (!row.rule) continue;
    byRule.set(row.rule, [...(byRule.get(row.rule) ?? []), row]);
  }
  function apply() {
    updateRecord((r) => applyRulePack(r, { packId: pack.id }, webOpDeps));
    onClose();
  }
  return (
    <Dialog open onClose={onClose}>
      <div className="flex w-[36rem] max-w-full flex-col gap-3">
        <h3 className="text-lg font-medium">{t('setup.rules.pack.preview.title', { pack: packName(pack.id) })}</h3>
        <p className="text-sm text-muted">
          {t('setup.rules.pack.disclaimer', { pack: packName(pack.id), version: `v${pack.version}`, published: pack.published })}
        </p>
        <p className="text-sm text-muted">{t('setup.rules.pack.preview.caution')}</p>
        <h4 className="font-medium">{t('setup.rules.pack.preview.changes')}</h4>
        <Table>
          <tbody>
            {[...byRule].map(([rule, ruleRows]) => (
              <tr key={rule} className="border-b border-surface-2 align-top">
                <td className="p-2 font-medium">{ruleTitle(rule as RowId)}</td>
                <td className="flex flex-col gap-2 p-2">
                  {ruleRows.map((row) => (
                    <div key={`${row.packId}@${row.version}:${row.provisionId}`} className="flex flex-col gap-1 text-sm">
                      <span className="flex flex-wrap items-center gap-2">
                        <KindBadge kind={row.kind} />
                        <Badge variant={row.status === 'alreadySet' ? 'ok' : 'muted'}>
                          {t(row.status === 'alreadySet' ? 'setup.rules.pack.preview.alreadySet' : 'setup.rules.pack.preview.changed')}
                        </Badge>
                      </span>
                      <span>{row.label}</span>
                      <span className="text-xs text-muted">
                        {t('setup.rules.pack.preview.current')}: {formatValue(row.currentValue)} → {t('setup.rules.pack.preview.packValue')}:{' '}
                        {formatValue(row.packValue)}
                      </span>
                      {row.note && <span className="text-xs text-muted">{row.note}</span>}
                      <span className="text-xs">
                        <Citation row={row} />
                      </span>
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
        {skipped.length > 0 && (
          <>
            <h4 className="font-medium">{t('setup.rules.pack.preview.notApplied')}</h4>
            <ul className="flex flex-col gap-2 text-sm">
              {skipped.map((row) => (
                <li key={`${row.packId}@${row.version}:${row.provisionId}`} className="flex flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <KindBadge kind={row.kind} />
                    <span className="text-xs text-muted">{t('setup.rules.pack.preview.notAppliedHint')}</span>
                  </span>
                  <span>{row.label}</span>
                  {row.reason && <span className="text-xs text-muted">{row.reason}</span>}
                  <span className="text-xs">
                    <Citation row={row} />
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('setup.doctor.cancel')}
          </Button>
          <Button onClick={apply}>{t('setup.rules.pack.preview.apply')}</Button>
        </div>
      </div>
    </Dialog>
  );
}

function Provenance({ record }: { record: DepartmentRecord }) {
  const provenance = record.rulePack;
  if (!provenance) return null;
  const pack = packEntry(provenance.id, provenance.version);
  const pendingText = (id: string) => pack.provisions.find((p) => p.id === id)?.text ?? id;
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p>
        {t('setup.rules.pack.disclaimer', { pack: packName(pack.id), version: `v${pack.version}`, published: pack.published })}
      </p>
      {provenance.modifiedAt && <p className="text-muted">{t('setup.rules.pack.modified')}</p>}
      {provenance.pending.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-muted">{t('setup.rules.pack.pending')}</p>
          <ul className="flex flex-col gap-1 text-muted">
            {provenance.pending.map((id) => (
              <li key={id}>
                {pendingText(id)} — {t('setup.rules.pack.preview.notAppliedHint')}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * The Rule-packs section of the Rules step (plan 222b, Steps 1–2): pack
 * cards with source links, a preview dialog with an explicit Apply, and the
 * provenance + disclaimer line. Packs never apply themselves.
 */
export function RulePacksPanel() {
  const { record } = useDepartmentEditor();
  const [previewId, setPreviewId] = useState<RulePack['id'] | null>(null);
  if (!record) return null;
  const preview = previewId ? packEntry(previewId, rulePack(previewId).version) : null;
  return (
    <Card className="flex flex-col gap-3">
      <h4 className="font-medium">{t('setup.rules.pack.heading')}</h4>
      <p className="text-sm text-muted">{t('setup.rules.pack.description')}</p>
      {PACKS.map((pack) => (
        <div key={`${pack.id}@${pack.version}`} className="flex flex-col gap-1 border-b border-surface-2 pb-3 text-sm">
          <span className="font-medium">{packName(pack.id)}</span>
          <span className="text-xs text-muted">
            {pack.jurisdiction} — {pack.scope}
          </span>
          <span className="text-xs text-muted">
            {t('setup.rules.pack.version', { version: pack.version, published: pack.published })} —{' '}
            {t(pack.effective.to ? 'setup.rules.pack.effectiveRange' : 'setup.rules.pack.effectiveFrom', {
              from: pack.effective.from,
              to: pack.effective.to ?? '',
            })}
          </span>
          {pack.base && <span className="text-xs text-muted">{t('setup.rules.pack.base', { base: packName(pack.base) })}</span>}
          <span className="text-xs">
            <a href={pack.source.url} target="_blank" rel="noreferrer" className="inline-flex items-center text-accent underline pointer-coarse:min-h-11 pointer-coarse:py-3.5">
              {t('setup.rules.pack.source', { title: pack.source.title })}
            </a>
          </span>
          <span>
            <Button variant="secondary" onClick={() => setPreviewId(pack.id)}>
              {t('setup.rules.pack.preview')}
            </Button>
          </span>
        </div>
      ))}
      <Provenance record={record} />
      {preview && <PreviewDialog pack={preview} onClose={() => setPreviewId(null)} />}
    </Card>
  );
}
