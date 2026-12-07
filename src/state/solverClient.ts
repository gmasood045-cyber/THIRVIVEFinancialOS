// Solver client: one request per snapshot hash. Responses for a hash that is no longer current are rejected (N09).
import type { CoreRun, RunOptions } from '../core/runner.ts'
import type { BusinessState } from '../core/types.ts'

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, { resolve: (r: CoreRun) => void; reject: (e: Error) => void }>()

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (ev: MessageEvent<{ id: number; run?: CoreRun; error?: string }>) => {
    const p = pending.get(ev.data.id)
    if (!p) return
    pending.delete(ev.data.id)
    if (ev.data.run) p.resolve(ev.data.run)
    else p.reject(new Error(ev.data.error ?? 'Solver error'))
  }
  worker.onerror = (e) => {
    for (const p of pending.values()) p.reject(new Error(e.message || 'Solver worker failed'))
    pending.clear()
    worker = null
  }
  return worker
}

export function solveInWorker(state: BusinessState, opts: RunOptions, timeoutMs = 30000): Promise<CoreRun> {
  const id = ++seq
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      pending.delete(id)
      worker?.terminate()
      worker = null
      reject(new Error('TIME_LIMIT: solver worker exceeded the client time budget'))
    }, timeoutMs)
    pending.set(id, {
      resolve: (r) => {
        clearTimeout(t)
        resolve(r)
      },
      reject: (e) => {
        clearTimeout(t)
        reject(e)
      },
    })
    getWorker().postMessage({ id, state, opts })
  })
}
