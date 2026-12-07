// THIRVIVE CORE solver worker: HiGHS MILP + independent verification off the UI thread.
import highsLoader from 'highs'
import wasmUrl from 'highs/runtime?url'
import { runCore, type RunOptions } from '../core/runner.ts'
import { createHighsSolver, type LPSolver } from '../core/solver/milp.ts'
import type { BusinessState } from '../core/types.ts'

let solver: Promise<LPSolver> | null = null
const getSolver = () => (solver ??= highsLoader({ locateFile: () => wasmUrl }).then((h: unknown) => createHighsSolver(h)))

self.onmessage = async (ev: MessageEvent<{ id: number; state: BusinessState; opts: RunOptions }>) => {
  const { id, state, opts } = ev.data
  try {
    const s = await getSolver()
    const run = runCore(state, s, opts)
    ;(self as unknown as Worker).postMessage({ id, run })
  } catch (e) {
    ;(self as unknown as Worker).postMessage({ id, error: String(e) })
  }
}
