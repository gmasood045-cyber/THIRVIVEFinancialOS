// Single application store. One canonical, versioned business state per workspace; every screen, KPI, agent,
// solver call and 3D object reads from the current snapshot. Persistence adapter: localStorage (replaceable).
import { create } from 'zustand'
import type { AgentId, AskAnswer, BoardStep } from '../core/agents.ts'
import { DATASETS } from '../core/datasets.ts'
import { fixtureToState, type FixtureJson } from '../core/fixture.ts'
import * as G from '../core/governance.ts'
import type { CoreRun } from '../core/runner.ts'
import type { BusinessState, ChangeKind, DistrictId, PathMode } from '../core/types.ts'
import fixtureJson from '../../reference/Financial_Tests/protect_your_cash_fixture.json'
import { solveInWorker } from './solverClient.ts'

export type Lang = 'en' | 'ar'
export type Quality = 'auto' | 'high' | 'balanced' | 'low'
export type Selection = { kind: 'district'; id: DistrictId } | { kind: 'line'; id: string } | { kind: 'core' } | null
export type AgentState = 'idle' | 'queued' | 'running' | 'completed' | 'error'

export interface UIState {
  lang: Lang
  mode: PathMode
  day: number
  selected: Selection
  quality: Quality
  reducedMotion: boolean
  sound: 0 | 1 | 2
  volume: number
  table: boolean
  follow: boolean
  overlay: 'none' | 'plan'
  playing: boolean
  actor: string
  replayVersion: number | null
  squad: boolean
  voiceConsent: boolean
  tourDone: boolean
  labAlt: string
}

export interface Toast {
  id: number
  tone: 'info' | 'ok' | 'warn' | 'err'
  text: string
}

export interface Store {
  workspaces: Record<string, G.Workspace>
  order: string[]
  activeId: string
  runs: Record<string, CoreRun>
  solver: { status: 'idle' | 'running' | 'error'; lastMs: number | null; rejected: number; error: string | null; pendingHash: string | null; log: { at: string; hash: string; outcome: string; ms: number }[] }
  ui: UIState
  board: { steps: BoardStep[]; index: number; running: boolean; hash: string | null }
  agents: Record<AgentId, { state: AgentState; task: string }>
  asks: AskAnswer[]
  toasts: Toast[]
  setUI: (p: Partial<UIState>) => void
  select: (s: Selection) => void
  setActive: (id: string) => void
  update: (fn: (ws: G.Workspace) => G.Workspace) => void
  commit: (next: BusinessState, meta: { reason: string; kind: ChangeKind }) => void
  requestRun: (force?: boolean) => void
  toast: (tone: Toast['tone'], text: string) => void
  setAgent: (id: AgentId, state: AgentState, task: string) => void
  setBoard: (b: Partial<Store['board']>) => void
  addAsk: (a: AskAnswer) => void
  addWorkspace: (state: BusinessState) => void
  resetAll: () => void
}

const KEY = 'thirvive-next-v1'
export function seedWorkspaces(): { workspaces: Record<string, G.Workspace>; order: string[] } {
  const members: G.Member[] = [
    { id: 'owner', name: 'Asmaa Dawood', role: 'owner', scopes: ['all'] },
    { id: 'finance', name: 'Karim Adel', role: 'finance', scopes: ['cash', 'scenarios', 'actions'] },
    { id: 'accountant', name: 'Mona Farid', role: 'accountant', scopes: ['evidence', 'reconcile'] },
    { id: 'operations', name: 'Omar Said', role: 'operations', scopes: ['actions'] },
    { id: 'advisor', name: 'Dr. Laila Hassan', role: 'advisor', scopes: ['scenarios:read', 'comment'] },
  ]
  const states = [fixtureToState(fixtureJson as FixtureJson), ...DATASETS.map((d) => d.build())]
  const workspaces: Record<string, G.Workspace> = {}
  for (const s of states) workspaces[s.business.id] = G.createWorkspace(s, members)
  return { workspaces, order: states.map((s) => s.business.id) }
}

interface Persisted {
  v: 1
  workspaces: Record<string, G.Workspace>
  order: string[]
  activeId: string
  ui: Partial<UIState>
}
function load(): Persisted | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const p = JSON.parse(raw) as Persisted
    return p.v === 1 && p.order?.length ? p : null
  } catch {
    return null
  }
}

const prefersReduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
const urlParams = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams()
const persisted = load()
const seed = persisted ?? { ...seedWorkspaces(), activeId: 'ws-delta', ui: {} }
const defaultUI: UIState = { lang: 'en', mode: 'safety', day: 0, selected: null, quality: 'auto', reducedMotion: prefersReduced, sound: 0, volume: 0.3, table: false, follow: false, overlay: 'plan', playing: false, actor: 'owner', replayVersion: null, squad: false, voiceConsent: false, tourDone: false, labAlt: 'with_financing' }
const AGENT_IDS: AgentId[] = ['cfo', 'guardian', 'recovery', 'detective', 'architect', 'operations']

export const useStore = create<Store>((set, get) => ({
  workspaces: seed.workspaces,
  order: seed.order,
  activeId: urlParams.get('ws') && seed.workspaces[urlParams.get('ws')!] ? urlParams.get('ws')! : seed.activeId,
  runs: {},
  solver: { status: 'idle', lastMs: null, rejected: 0, error: null, pendingHash: null, log: [] },
  ui: { ...defaultUI, ...seed.ui, selected: null, playing: false, replayVersion: null, ...(urlParams.get('lang') === 'ar' ? { lang: 'ar' as Lang } : {}), ...(urlParams.get('quality') ? { quality: urlParams.get('quality') as Quality } : {}) },
  board: { steps: [], index: 0, running: false, hash: null },
  agents: Object.fromEntries(AGENT_IDS.map((id) => [id, { state: 'idle', task: 'Waiting for a question or a material change' }])) as Store['agents'],
  asks: [],
  toasts: [],
  setUI: (p) => set((s) => ({ ui: { ...s.ui, ...p } })),
  select: (sel) => set((s) => ({ ui: { ...s.ui, selected: sel } })),
  setActive: (id) => {
    set((s) => ({ activeId: id, ui: { ...s.ui, selected: null, day: 0, replayVersion: null }, board: { steps: [], index: 0, running: false, hash: null } }))
    get().requestRun()
  },
  update: (fn) => {
    const { workspaces, activeId } = get()
    const next = fn(workspaces[activeId])
    set({ workspaces: { ...workspaces, [activeId]: next } })
    get().requestRun()
  },
  commit: (next, meta) => {
    const { workspaces, activeId, ui } = get()
    const r = G.commitSnapshot(workspaces[activeId], next, { actor: ui.actor, reason: meta.reason, kind: meta.kind })
    set({ workspaces: { ...workspaces, [activeId]: r.ws } })
    if (r.change.material) get().toast('warn', `Material change: ${r.change.reasons.join('; ')}. ${r.ws.reopt.at(-1)?.invalidatedPlans.length ? 'Plans marked Needs Refresh; approvals invalidated. ' : ''}Re-optimizing…`)
    get().requestRun()
  },
  requestRun: (force = false) => {
    const { workspaces, activeId, runs, solver } = get()
    const ws = workspaces[activeId]
    const snap = G.current(ws)
    if (!force && (runs[snap.hash] || solver.pendingHash === snap.hash)) return
    const t0 = performance.now()
    set((s) => ({ solver: { ...s.solver, status: 'running', pendingHash: snap.hash, error: null } }))
    const done = (outcome: string) => set((s) => ({ solver: { ...s.solver, log: [...s.solver.log.slice(-29), { at: new Date().toISOString(), hash: snap.hash, outcome, ms: Math.round(performance.now() - t0) }] } }))
    solveInWorker(snap.state, { snapshotHash: snap.hash, snapshotVersion: snap.version })
      .then((run) => {
        const cur = G.current(get().workspaces[get().activeId])
        if (run.snapshotHash !== cur.hash) {
          // Stale solver response: computed on a snapshot that is no longer current — rejected, never displayed.
          set((s) => ({ solver: { ...s.solver, rejected: s.solver.rejected + 1 }, runs: s.runs }))
          done(`REJECTED stale response for v${run.snapshotVersion}`)
          get().update((w) => ({ ...w, reopt: w.reopt.map((r, i, a) => (i === a.length - 1 ? { ...r, rejectedRuns: [...r.rejectedRuns, run.runId] } : r)) }))
          return
        }
        set((s) => ({ runs: { ...s.runs, [run.snapshotHash]: run }, solver: { ...s.solver, status: 'idle', pendingHash: s.solver.pendingHash === run.snapshotHash ? null : s.solver.pendingHash, lastMs: Math.round(run.timings.totalMs) } }))
        done(`${run.primary.label} · ${run.primary.codes.join('+') || 'no action'}`)
      })
      .catch((e: Error) => {
        set((s) => ({ solver: { ...s.solver, status: 'error', error: e.message, pendingHash: null } }))
        done(`ERROR ${e.message}`)
      })
  },
  toast: (tone, text) => {
    const id = Date.now() + Math.random()
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, tone, text }] }))
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 6500)
  },
  setAgent: (id, state, task) => set((s) => ({ agents: { ...s.agents, [id]: { state, task } } })),
  setBoard: (b) => set((s) => ({ board: { ...s.board, ...b } })),
  addAsk: (a) => set((s) => ({ asks: [...s.asks.slice(-19), a] })),
  addWorkspace: (state) => {
    const ws = G.createWorkspace(state, G.current(Object.values(get().workspaces)[0]) ? Object.values(get().workspaces)[0].members : undefined)
    set((s) => ({ workspaces: { ...s.workspaces, [ws.id]: ws }, order: [...s.order.filter((x) => x !== ws.id), ws.id] }))
    get().setActive(ws.id)
  },
  resetAll: () => {
    const s = seedWorkspaces()
    set({ ...s, activeId: 'ws-delta', runs: {}, asks: [], board: { steps: [], index: 0, running: false, hash: null } })
    get().requestRun()
  },
}))

let saveTimer: ReturnType<typeof setTimeout> | null = null
function persist() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  const s = useStore.getState()
  try {
    const p: Persisted = { v: 1, workspaces: s.workspaces, order: s.order, activeId: s.activeId, ui: { lang: s.ui.lang, mode: s.ui.mode, quality: s.ui.quality, sound: s.ui.sound, volume: s.ui.volume, reducedMotion: s.ui.reducedMotion, actor: s.ui.actor, squad: s.ui.squad, tourDone: s.ui.tourDone } }
    localStorage.setItem(KEY, JSON.stringify(p))
  } catch {
    /* storage quota: in-memory only */
  }
}
useStore.subscribe((s, prev) => {
  // Governance data is saved immediately so a refresh can never lose an approval or receipt.
  if (s.workspaces !== prev.workspaces || s.activeId !== prev.activeId) return persist()
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(persist, 400)
})
if (typeof window !== 'undefined') {
  addEventListener('pagehide', persist)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && persist())
}

// ---------------------------------------------------------------- selectors
export const useWorkspace = () => useStore((s) => s.workspaces[s.activeId])
/** Snapshot in view: the replayed frozen version when Time Machine replay is on, else the current one. */
export const useSnapshot = () =>
  useStore((s) => {
    const ws = s.workspaces[s.activeId]
    if (s.ui.replayVersion !== null) return ws.snapshots.find((x) => x.version === s.ui.replayVersion) ?? G.current(ws)
    return G.current(ws)
  })
export const useRun = (): CoreRun | null =>
  useStore((s) => {
    const ws = s.workspaces[s.activeId]
    const h = s.ui.replayVersion !== null ? ws.snapshots.find((x) => x.version === s.ui.replayVersion)?.hash : G.current(ws).hash
    return h ? (s.runs[h] ?? null) : null
  })

// Read-only handle for automated browser verification (tests/e2e). Exposes state, never setters.
if (typeof window !== 'undefined') (window as unknown as { __thirvive?: { getState: () => Store } }).__thirvive = { getState: () => useStore.getState() }
