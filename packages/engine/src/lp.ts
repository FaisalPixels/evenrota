/**
 * A small solver-neutral linear model. Rules are written against this, not
 * against HiGHS, so the solver can be swapped (see ADR 0001). Fixed variables
 * are folded into constants as rows are added, so a Pinned Call costs the
 * solver nothing.
 */

export type VarKind = 'binary' | 'integer' | 'continuous';
export type Op = '<=' | '>=' | '=';

export interface Term {
  v: number;
  c: number;
}

export interface Row {
  terms: Term[];
  op: Op;
  rhs: number;
}

export class LinearModel {
  readonly kind: VarKind[] = [];
  readonly lb: number[] = [];
  readonly ub: number[] = [];
  readonly fixed: (number | undefined)[] = [];
  readonly rows: Row[] = [];
  /** Rows with no free variable that did not hold (e.g. two Pinned Calls that overlap). */
  droppedViolated = 0;

  addVar(kind: VarKind, lb = 0, ub = kind === 'binary' ? 1 : Number.POSITIVE_INFINITY): number {
    this.kind.push(kind);
    this.lb.push(lb);
    this.ub.push(ub);
    this.fixed.push(undefined);
    return this.kind.length - 1;
  }

  fix(v: number, value: number): void {
    this.fixed[v] = value;
  }

  isFixed(v: number): boolean {
    return this.fixed[v] !== undefined;
  }

  get size(): number {
    return this.kind.length;
  }

  /**
   * Adds a row after folding fixed variables into the right-hand side.
   * Returns false when no free variable remains (the row is then only checked).
   * With `clampNegativeRhs`, a `<=` row whose free terms are all non-negative
   * never demands the impossible: fixed Calls that already break a Hard limit
   * are reported by the validator instead of making the model infeasible.
   */
  addRow(terms: Term[], op: Op, rhs: number, clampNegativeRhs = false): boolean {
    const merged = new Map<number, number>();
    let constant = 0;
    for (const t of terms) {
      const f = this.fixed[t.v];
      if (f !== undefined) constant += t.c * f;
      else merged.set(t.v, (merged.get(t.v) ?? 0) + t.c);
    }
    const free: Term[] = [];
    for (const [v, c] of merged) if (Math.abs(c) > 1e-12) free.push({ v, c });
    let r = rhs - constant;
    if (free.length === 0) {
      const ok = op === '<=' ? r >= -1e-9 : op === '>=' ? r <= 1e-9 : Math.abs(r) <= 1e-9;
      if (!ok) this.droppedViolated++;
      return false;
    }
    if (clampNegativeRhs && op === '<=' && r < 0 && free.every((t) => t.c >= 0 && this.lb[t.v]! >= 0)) r = 0;
    this.rows.push({ terms: free, op, rhs: r });
    return true;
  }

  /** Objective value at a solution, fixed variables included. */
  evaluate(objective: Term[], values: ArrayLike<number>): number {
    let sum = 0;
    for (const t of objective) sum += t.c * (this.fixed[t.v] ?? values[t.v] ?? 0);
    return sum;
  }
}

/** Writes the model in CPLEX LP format, which HiGHS (and CBC, SCIP, Gurobi) read. */
export function writeLP(model: LinearModel, objective: Term[], extraRows: Row[] = []): string {
  const used = new Set<number>();
  const obj = new Map<number, number>();
  for (const t of objective) {
    if (model.fixed[t.v] !== undefined) continue;
    obj.set(t.v, (obj.get(t.v) ?? 0) + t.c);
  }
  const rows = [...model.rows, ...extraRows.map((r) => foldRow(model, r)).filter((r): r is Row => r !== null)];
  for (const r of rows) for (const t of r.terms) used.add(t.v);
  for (const [v, c] of obj) if (Math.abs(c) > 1e-12) used.add(v);

  const out: string[] = ['Minimize'];
  const objTerms = [...obj].filter(([, c]) => Math.abs(c) > 1e-12).map(([v, c]) => ({ v, c }));
  if (objTerms.length === 0) {
    const any = used.values().next();
    out.push(any.done ? ' obj: 0 dummy' : ` obj: 0 v${any.value}`);
    if (any.done) used.add(-1);
  } else {
    out.push(` obj: ${expression(objTerms)}`);
  }
  out.push('Subject To');
  rows.forEach((r, i) => out.push(` r${i}: ${expression(r.terms)} ${r.op} ${num(r.rhs)}`));
  if (rows.length === 0) out.push(' r0: 0 dummy >= 0');

  const bounds: string[] = [];
  const generals: string[] = [];
  const binaries: string[] = [];
  for (const v of used) {
    if (v < 0) {
      bounds.push(' dummy = 0');
      continue;
    }
    const name = `v${v}`;
    const kind = model.kind[v];
    const lb = model.lb[v]!;
    const ub = model.ub[v]!;
    if (kind === 'binary') {
      binaries.push(name);
      continue;
    }
    if (kind === 'integer') generals.push(name);
    const lo = lb === Number.NEGATIVE_INFINITY ? '-inf' : num(lb);
    const hi = ub === Number.POSITIVE_INFINITY ? '+inf' : num(ub);
    bounds.push(` ${lo} <= ${name} <= ${hi}`);
  }
  if (bounds.length) out.push('Bounds', ...bounds);
  if (generals.length) out.push('Generals', ...chunk(generals));
  if (binaries.length) out.push('Binaries', ...chunk(binaries));
  out.push('End', '');
  return out.join('\n');
}

function foldRow(model: LinearModel, row: Row): Row | null {
  let constant = 0;
  const terms: Term[] = [];
  for (const t of row.terms) {
    const f = model.fixed[t.v];
    if (f !== undefined) constant += t.c * f;
    else terms.push(t);
  }
  if (terms.length === 0) return null;
  return { terms, op: row.op, rhs: row.rhs - constant };
}

function expression(terms: Term[]): string {
  const parts: string[] = [];
  terms.forEach((t, i) => {
    const sign = t.c < 0 ? '-' : '+';
    const mag = Math.abs(t.c);
    const coef = mag === 1 ? '' : `${num(mag)} `;
    parts.push(i === 0 ? `${t.c < 0 ? '- ' : ''}${coef}v${t.v}` : `${sign} ${coef}v${t.v}`);
  });
  // Keep lines readable; the LP format allows an expression to continue on the next line.
  const lines: string[] = [];
  for (let i = 0; i < parts.length; i += 40) lines.push(parts.slice(i, i + 40).join(' '));
  return lines.join('\n   ');
}

function num(x: number): string {
  if (Number.isInteger(x)) return String(x);
  const s = x.toFixed(9);
  return s.replace(/0+$/, '').replace(/\.$/, '');
}

function chunk(names: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < names.length; i += 20) out.push(` ${names.slice(i, i + 20).join(' ')}`);
  return out;
}
