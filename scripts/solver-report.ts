// Writes submission/solver_results.json from real CORE runs (HiGHS) on the fixture and all datasets.
// Run: node --experimental-strip-types --no-warnings scripts/solver-report.ts
import fs from 'node:fs'
import highsLoader from 'highs'
import { DATASETS } from '../src/core/datasets.ts'
import { fixtureToState, type FixtureJson } from '../src/core/fixture.ts'
import { runCore } from '../src/core/runner.ts'
import type { BusinessState } from '../src/core/types.ts'
import { deepClone } from '../src/core/util.ts'

const egp = (m: number | null | undefined) => (m === null || m === undefined ? null : m / 100)
const fixture = JSON.parse(fs.readFileSync('reference/Financial_Tests/protect_your_cash_fixture.json', 'utf8')) as FixtureJson
const solver = (await import('../src/core/solver/milp.ts')).createHighsSolver(await highsLoader())

const isMoney = (k: string) => /Minor$|^low$|Gap$|Shortfall$|^ending$/.test(k)
const money = (o: Record<string, unknown> | null | undefined) => (o ? Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'path').map(([k, v]) => (typeof v === 'number' && isMoney(k) ? [k.replace(/Minor$/, '') + 'Egp', egp(v)] : [k, v]))) : null)
const runOf = (x: { status: string; selectedCodes: string[]; targetMet: boolean | null; partial: boolean; elapsedMs: number; stages: unknown[]; excluded: unknown[]; proof: string; engine: string } | null) => x && { status: x.status, selectedCodes: x.selectedCodes, targetMet: x.targetMet, partial: x.partial, elapsedMs: Math.round(x.elapsedMs * 10) / 10, stages: x.stages, excluded: x.excluded, proof: x.proof, engine: x.engine }

function summarize(state: BusinessState) {
  const r = runCore(state, solver)
  return {
    workspace: state.business.name,
    snapshotHash: r.snapshotHash,
    detectedState: r.detection,
    objective: r.objective,
    engine: r.engine,
    problem: r.problemSummary,
    strict: runOf(r.strict as never),
    diagnostic: runOf(r.diagnostic as never),
    primary: { kind: r.primary.kind, status: r.primary.status, label: r.primary.label, codes: r.primary.codes, targetMet: r.primary.targetMet, metrics: money(r.primary.metrics as never) },
    verification: r.verification,
    oracle: { applicable: r.oracle.applicable, combinations: r.oracle.combinations, reason: (r.oracle as { reason?: string }).reason ?? null, rows: r.oracle.rows.map((x) => ({ ...money(x.eval as never), codes: x.codes.join('+') || 'none', reserveFeasible: x.reserveFeasible })) },
    oracleAgrees: r.oracleAgrees,
    beamBenchmark: { best: r.beam.best?.codes ?? null, low: egp(r.beam.best?.eval.low), matchesMilp: r.beamMatchesMilp, note: r.beam.note },
    alternatives: r.alternatives.map((a) => ({ id: a.id, label: a.label, codes: a.codes, status: a.status, targetMet: a.targetMet, low: egp(a.metrics.low), requiresEnabling: a.requiresEnabling ?? [] })),
    stressFailures: r.stress?.failures.map((f) => (f as { id?: string; label?: string }).label ?? (f as { id?: string }).id) ?? [],
    timingsMs: Object.fromEntries(Object.entries(r.timings).map(([k, v]) => [k, Math.round((v as number) * 10) / 10])),
  }
}

const fx = fixtureToState(deepClone(fixture))
const withF = { ...fx, facilities: fx.facilities.map((f) => ({ ...f, enabled: true })) }
const out = {
  generatedAt: new Date().toISOString(),
  solver: 'HiGHS 1.16.0 (npm highs, WebAssembly) — lexicographic MILP; exhaustive-enumeration oracle; beam search as benchmark only',
  fixture: { id: 'TV-PYC-91-v1', run: summarize(fx), runWithOptionalF: summarize(withF) },
  datasets: DATASETS.map((d) => summarize(d.build())),
}
fs.mkdirSync('submission', { recursive: true })
fs.writeFileSync('submission/solver_results.json', JSON.stringify(out, null, 2))
console.log(JSON.stringify({ fixture: out.fixture.run.primary, F: [out.fixture.runWithOptionalF.primary.label, out.fixture.runWithOptionalF.primary.metrics], table: out.fixture.run.oracle.rows.map((r) => `${r.codes} ${r.low}`), datasets: out.datasets.map((d) => [d.workspace, d.objective.mission, d.primary.codes.join('+'), d.primary.label, d.oracleAgrees, d.timingsMs.totalMs]) }, null, 1))
