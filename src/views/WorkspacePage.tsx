import { Database, FileUp, Lock, Plug, Plus, Settings2, SlidersHorizontal, Wallet } from 'lucide-react'
import { useState } from 'react'
import { NavLink, useParams } from 'react-router'
import readXlsxFile from 'read-excel-file/browser'
import { remainingOf } from '../core/cash.ts'
import { current } from '../core/governance.ts'
import { ingestRows, normalizeRows, parseCSV, type IngestReport } from '../core/ingest.ts'
import type { BusinessState, Category, Certainty, SourceSystem } from '../core/types.ts'
import { commitState } from '../state/ops.ts'
import { useStore, useWorkspace, type Quality } from '../state/store.ts'
import { Btn, cx, KV, Note, Panel, Pill, Section, Seg, Table, useFmt } from '../ui/kit.tsx'

const TABS = [
  ['profile', 'Profile & policy', SlidersHorizontal],
  ['data', 'Data editor', Database],
  ['import', 'Import', FileUp],
  ['connections', 'Connections', Plug],
  ['privacy', 'Privacy', Lock],
  ['model', 'Model explorer', Wallet],
  ['settings', 'Settings', Settings2],
  ['new', 'New workspace', Plus],
] as const

export default function WorkspacePage() {
  const { panel = 'profile' } = useParams()
  const ws = useWorkspace()
  return (
    <div className="mx-auto flex min-w-0 max-w-6xl flex-col gap-4 *:min-w-0">
      <Panel kicker="Workspace" title={ws.name} icon={<Wallet size={18} />}>
        <nav aria-label="Workspace" className="flex flex-wrap gap-1">
          {TABS.map(([k, l, I]) => (
            <NavLink key={k} to={`/workspace/${k}`} className={({ isActive }) => cx('inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold', isActive || (panel === k && k === 'profile') ? 'bg-[#2f6bff] text-white' : 'text-mut hover:bg-white/5 hover:text-ink')}>
              <I size={14} />
              {l}
            </NavLink>
          ))}
        </nav>
      </Panel>
      {panel === 'data' ? <DataEditor /> : panel === 'import' ? <Import /> : panel === 'connections' ? <Connections /> : panel === 'privacy' ? <Privacy /> : panel === 'model' ? <Model /> : panel === 'settings' ? <SettingsPanel /> : panel === 'new' ? <NewWorkspace /> : <Profile />}
    </div>
  )
}

function Profile() {
  const ws = useWorkspace()
  const f = useFmt()
  const s = current(ws).state
  const [reserve, setReserve] = useState(String(s.policy.reserveMinor / 100))
  const [defer, setDefer] = useState(String(s.policy.maxSupplierDeferralDays))
  return (
    <div className="grid gap-4 *:min-w-0 lg:grid-cols-2">
      <Panel kicker="Business profile" title={s.business.name}>
        <KV k="Sector" v={s.business.sector} />
        <KV k="Currency · timezone" v={`${s.business.currency} · ${s.business.timezone}`} />
        <KV k="Actual balance as of" v={`${f.date(s.business.asOf)} · ${f.money(s.business.openingMinor)}`} />
        <KV k="Accounts" v={s.business.accounts.map((a) => a.name).join(', ')} />
        <KV k="Data" v={s.business.synthetic ? <Pill tone="violet">synthetic</Pill> : 'real'} />
        {s.business.fixtureId && <KV k="Fixture" v={s.business.fixtureId} mono />}
        <Note>{s.business.note}</Note>
      </Panel>
      <Panel kicker={`Policy ${s.policy.version} · from ${s.policy.validFrom}`} title="Guardrails (not a configuration studio)">
        <Note>THIRVIVE infers the objective from data. These are owner-confirmed guardrails only; every change creates a new snapshot and re-optimizes.</Note>
        <label className="flex items-center justify-between gap-2 text-[12.5px]">
          Minimum cash reserve ({s.policy.reserveSource})
          <input value={reserve} onChange={(e) => setReserve(e.target.value)} inputMode="decimal" className="w-32 rounded-lg border border-line bg-bg px-2 py-1 text-end" />
        </label>
        <label className="flex items-center justify-between gap-2 text-[12.5px]">
          Max supplier deferral (days)
          <input value={defer} onChange={(e) => setDefer(e.target.value)} inputMode="numeric" className="w-32 rounded-lg border border-line bg-bg px-2 py-1 text-end" />
        </label>
        <KV k="Financing allowed" v={s.policy.allowFinancing ? 'yes (only verified facilities)' : 'no'} />
        <KV k="Approvers" v={s.policy.approvers.join(', ')} />
        <KV k="Materiality" v={f.money(s.policy.materialityMinor)} />
        <Btn
          variant="primary"
          onClick={() =>
            commitState(
              (n) => {
                n.policy.reserveMinor = Math.round(Number(reserve) * 100)
                n.policy.reserveSource = 'confirmed'
                n.policy.maxSupplierDeferralDays = Math.max(0, Math.round(Number(defer)))
                n.policy.version = `POL-${Number(n.policy.version.split('-')[1] ?? 1) + 1}`
              },
              `Owner confirmed reserve ${reserve} and deferral ${defer}d`,
              'policy',
            )
          }
        >
          Confirm policy
        </Btn>
      </Panel>
    </div>
  )
}

const CATS: Category[] = ['receivable', 'payable', 'payroll', 'tax', 'rent', 'subscription', 'operating', 'discretionary', 'loan_repayment', 'other']

function DataEditor() {
  const ws = useWorkspace()
  const f = useFmt()
  const s = current(ws).state
  const [edit, setEdit] = useState<string | null>(null)
  const [draft, setDraft] = useState({ date: '', amount: '', certainty: 'committed' as Certainty })
  const [nw, setNw] = useState({ label: '', amount: '', date: s.business.asOf, direction: 'in' as 'in' | 'out', category: 'receivable' as Category })
  const events = [...s.events].filter((e) => !e.cancelled).sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  return (
    <div className="grid gap-4 *:min-w-0 lg:grid-cols-[1.6fr_1fr]">
      <Panel kicker="Canonical events" title={`${events.length} economic events`}>
        <Note>Edits create a new immutable snapshot. Material edits mark plans Needs Refresh and invalidate approvals. Settled amounts are protected by bank evidence.</Note>
        <div className="max-h-[62vh] overflow-y-auto">
          <Table
            caption="Events"
            head={['ID', 'Label', 'Due', 'Amount', 'Remaining', 'Certainty', '']}
            rows={events.map((e) =>
              edit === e.id
                ? [
                    e.id,
                    e.label,
                    <input type="date" aria-label="Due date" value={draft.date} onChange={(x) => setDraft({ ...draft, date: x.target.value })} className="rounded border border-line bg-bg px-1" />,
                    <input aria-label="Amount" value={draft.amount} onChange={(x) => setDraft({ ...draft, amount: x.target.value })} className="w-24 rounded border border-line bg-bg px-1" />,
                    f.money(remainingOf(s, e)),
                    <select aria-label="Certainty" value={draft.certainty} onChange={(x) => setDraft({ ...draft, certainty: x.target.value as Certainty })} className="rounded border border-line bg-bg">
                      {['committed', 'expected', 'uncertain'].map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>,
                    <span className="flex gap-1">
                      <Btn
                        variant="primary"
                        onClick={() => {
                          commitState(
                            (n) => {
                              const t = n.events.find((x) => x.id === e.id)!
                              t.dueDate = draft.date
                              t.amountMinor = Math.round(Number(draft.amount) * 100)
                              t.certainty = draft.certainty
                            },
                            `Edited ${e.id}`,
                            'edit',
                          )
                          setEdit(null)
                        }}
                      >
                        Save
                      </Btn>
                      <Btn onClick={() => setEdit(null)}>Cancel</Btn>
                    </span>,
                  ]
                : [
                    <span className="font-mono text-[11px]">{e.id}</span>,
                    <span className="block max-w-[200px] truncate">{e.label}</span>,
                    f.date(e.dueDate),
                    <span className={e.direction === 'in' ? 'text-safe' : 'text-critical'}>{f.money((e.direction === 'in' ? 1 : -1) * e.amountMinor, { sign: true })}</span>,
                    f.money(remainingOf(s, e)),
                    <Pill tone={e.certainty === 'committed' ? 'safe' : e.certainty === 'expected' ? 'cyan' : 'watch'}>{e.certainty}</Pill>,
                    <Btn
                      onClick={() => {
                        setEdit(e.id)
                        setDraft({ date: e.dueDate, amount: String(e.amountMinor / 100), certainty: e.certainty })
                      }}
                      aria-label={`Edit ${e.id}`}
                    >
                      Edit
                    </Btn>,
                  ],
            )}
          />
        </div>
      </Panel>
      <Panel kicker="Add" title="New event">
        <input aria-label="Label" placeholder="Label / counterparty" value={nw.label} onChange={(e) => setNw({ ...nw, label: e.target.value })} className="rounded-lg border border-line bg-bg px-2 py-1.5 text-[12.5px]" />
        <div className="grid grid-cols-2 gap-2">
          <input aria-label="Amount" placeholder="Amount" value={nw.amount} onChange={(e) => setNw({ ...nw, amount: e.target.value })} inputMode="decimal" className="rounded-lg border border-line bg-bg px-2 py-1.5 text-[12.5px]" />
          <input aria-label="Date" type="date" value={nw.date} onChange={(e) => setNw({ ...nw, date: e.target.value })} className="rounded-lg border border-line bg-bg px-2 py-1.5 text-[12.5px]" />
        </div>
        <Seg label="Direction" value={nw.direction} options={[{ v: 'in', l: 'Money in' }, { v: 'out', l: 'Money out' }]} onChange={(v) => setNw({ ...nw, direction: v, category: v === 'in' ? 'receivable' : 'payable' })} />
        <select aria-label="Category" value={nw.category} onChange={(e) => setNw({ ...nw, category: e.target.value as Category })} className="rounded-lg border border-line bg-bg px-2 py-1.5 text-[12.5px]">
          {CATS.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <Btn
          variant="primary"
          disabled={!nw.label || !Number(nw.amount)}
          onClick={() => {
            const id = `MAN-${Date.now().toString(36).toUpperCase()}`
            commitState(
              (n) => {
                n.events.push({ id, category: nw.category, direction: nw.direction, counterpartyId: 'manual', label: nw.label, amountMinor: Math.round(Math.abs(Number(nw.amount)) * 100), currency: n.business.currency, dueDate: nw.date, certainty: 'expected', mandatory: ['payroll', 'tax', 'loan_repayment'].includes(nw.category), evidenceIds: [], sourceIds: [], changePaths: [] })
                if (!n.counterparties.some((c) => c.id === 'manual')) n.counterparties.push({ id: 'manual', name: 'Manual entry', kind: nw.direction === 'in' ? 'customer' : 'supplier' })
              },
              `Added ${id} ${nw.label}`,
              'edit',
            )
            setNw({ ...nw, label: '', amount: '' })
          }}
        >
          Add (as expected — needs evidence)
        </Btn>
      </Panel>
    </div>
  )
}

function Import() {
  const ws = useWorkspace()
  const commit = useStore((s) => s.commit)
  const [rep, setRep] = useState<IngestReport | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [system, setSystem] = useState<SourceSystem>('csv')
  const onFile = async (file: File) => {
    setErr(null)
    try {
      let table: (string | number | null)[][]
      if (/\.xlsx?$/i.test(file.name)) {
        const sheets = await readXlsxFile(file)
        table = (sheets[0]?.data ?? []).map((r) => r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : typeof c === 'boolean' ? String(c) : c)))
        setSystem('xlsx')
      } else {
        table = parseCSV(await file.text())
        setSystem('csv')
      }
      const sys: SourceSystem = /\.xlsx?$/i.test(file.name) ? 'xlsx' : 'csv'
      const rows = normalizeRows(table, sys)
      setRep(ingestRows(current(ws).state, rows, sys, new Date().toISOString().slice(0, 10)))
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <div className="grid gap-4 *:min-w-0 lg:grid-cols-[1fr_1.2fr]">
      <Panel kicker="Data Inbox" title="CSV / Excel import" icon={<FileUp size={18} />}>
        <Note>Rows are normalized, matched by reference (same reference ⇒ one economic event, merged not summed), near-duplicates go to review, and invalid rows are held — never counted as zero. Preview first; commit creates a new snapshot.</Note>
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-cyan/40 bg-cyan/[0.04] p-6 text-[12.5px] hover:bg-cyan/[0.08]">
          <FileUp size={22} className="text-cyan" />
          Choose a .csv, .xlsx or .xls file
          <input type="file" accept=".csv,.xlsx,.xls,text/csv" className="sr-only" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        </label>
        <div className="text-[11px] text-dim">Recognized headers: date/due_date, amount/amount_egp, counterparty/customer/supplier, id/reference/invoice, kind/category, certainty/status, direction.</div>
        {err && <Note tone="err">{err}</Note>}
      </Panel>
      <Panel kicker="Preview" title={rep ? `${rep.added.length} new · ${rep.merged.length} merged · ${rep.review.length} review · ${rep.rejected.length} held` : 'Nothing loaded'}>
        {rep && (
          <>
            <Table caption="Import sources" head={['Source', 'Match', 'Event', 'Rule']} rows={rep.state.sources.slice(current(ws).state.sources.length).map((s) => [<span className="font-mono text-[10.5px]">{s.id.slice(0, 22)}</span>, <Pill tone={s.match === 'new' ? 'safe' : s.match === 'merged' ? 'cyan' : s.match === 'review' ? 'watch' : 'critical'}>{s.match}</Pill>, s.economicEventId ?? '—', <span className="block max-w-[260px] truncate" title={s.rule}>{s.rule}</span>])} />
            <div className="flex gap-2">
              <Btn
                variant="primary"
                disabled={!rep.added.length && !rep.merged.length}
                onClick={() => {
                  commit(rep.state, { reason: `Imported ${system.toUpperCase()}: ${rep.added.length} new, ${rep.merged.length} merged, ${rep.review.length} to review`, kind: 'import' })
                  setRep(null)
                }}
              >
                Commit import
              </Btn>
              <Btn onClick={() => setRep(null)}>Discard</Btn>
            </div>
          </>
        )}
      </Panel>
    </div>
  )
}

function Connections() {
  const items = [
    ['Bank feed', 'Synthetic receipts via Ops → Outcomes', 'prototype'],
    ['Accounting (Xero / QuickBooks / Odoo)', 'Adapter interface defined; not connected', 'not connected'],
    ['Invoice register', 'CSV/Excel import', 'available'],
    ['Payment gateway', 'Not connected', 'not connected'],
    ['Email / messaging channel', 'Local outbox only — nothing is sent', 'prototype'],
    ['External LLM', 'Requires an authorized server-side key', 'not connected'],
  ]
  return (
    <Panel kicker="Connections" title="Source systems" icon={<Plug size={18} />}>
      <Note>No live integrations are configured in this prototype; channels are clearly labeled. Production connectors require a backend with credential storage.</Note>
      {items.map(([n, d, s]) => (
        <KV key={n} k={<span><b className="text-ink">{n}</b><span className="block text-[11px]">{d}</span></span>} v={<Pill tone={s === 'available' ? 'safe' : s === 'prototype' ? 'violet' : 'mut'}>{s}</Pill>} />
      ))}
    </Panel>
  )
}

function Privacy() {
  const ws = useWorkspace()
  return (
    <Panel kicker="Privacy & security" title="Data stays in this browser" icon={<Lock size={18} />}>
      <KV k="Storage" v="localStorage (this device only)" />
      <KV k="Network" v="No financial data is transmitted" />
      <KV k="Voice" v="Off by default; opt-in with consent; mic indicator" />
      <KV k="Members with access" v={ws.members.length} />
      <Note tone="warn">Prototype: no server-side authentication, encryption at rest or tenant isolation. Role checks run client-side for demonstration only.</Note>
      <Btn
        onClick={() => {
          const blob = new Blob([JSON.stringify(ws, null, 2)], { type: 'application/json' })
          const a = document.createElement('a')
          a.href = URL.createObjectURL(blob)
          a.download = `${ws.id}-export.json`
          a.click()
        }}
      >
        Export workspace JSON
      </Btn>
    </Panel>
  )
}

function Model() {
  const ws = useWorkspace()
  const snap = current(ws)
  const s = snap.state
  const counts: [string, number][] = [
    ['Counterparties', s.counterparties.length],
    ['Economic events', s.events.length],
    ['Settlements', s.settlements.length],
    ['Recurring rules', s.recurring.length],
    ['Facilities', s.facilities.length],
    ['Staffing plans', s.staffing.length],
    ['Investments', s.investments.length],
    ['Leakage findings', s.leakage.length],
    ['Evidence', s.evidence.length],
    ['Source records', s.sources.length],
    ['History days', s.history.length],
  ]
  return (
    <div className="grid gap-4 *:min-w-0 lg:grid-cols-2">
      <Panel kicker="Canonical Financial Model" title={`Snapshot v${snap.version}`}>
        <KV k="Hash" v={snap.hash.slice(0, 24)} mono />
        <KV k="Parent" v={snap.parentHash?.slice(0, 24) ?? '—'} mono />
        <KV k="Money" v="Integer minor units" />
        {counts.map(([k, v]) => (
          <KV key={k} k={k} v={v} />
        ))}
      </Panel>
      <Panel kicker="Versions" title={`${ws.snapshots.length} immutable snapshots`}>
        <Section title="History">
          {[...ws.snapshots].reverse().map((x) => (
            <div key={x.version} className="text-[12px]">
              <b>v{x.version}</b> · {x.changeKind} · {x.actor} · <span className="text-mut">{x.reason}</span>
            </div>
          ))}
        </Section>
        <Section title="Planning assumptions">
          <Note>
            {s.planning.label}: revenue {s.planning.revenueGrowthPctYear}%/yr, costs {s.planning.costInflationPctYear}%/yr. {s.planning.note}
          </Note>
        </Section>
      </Panel>
    </div>
  )
}

function SettingsPanel() {
  const ui = useStore((s) => s.ui)
  const setUI = useStore((s) => s.setUI)
  const resetAll = useStore((s) => s.resetAll)
  return (
    <Panel kicker="Preferences" title="Settings" icon={<Settings2 size={18} />}>
      <KV k="Language" v={<Seg label="Language" value={ui.lang} options={[{ v: 'en', l: 'English' }, { v: 'ar', l: 'العربية' }]} onChange={(v) => setUI({ lang: v })} />} />
      <KV k="3D quality" v={<Seg<Quality> label="Quality" value={ui.quality} options={[{ v: 'auto', l: 'Auto' }, { v: 'high', l: 'High' }, { v: 'balanced', l: 'Balanced' }, { v: 'low', l: 'Low' }]} onChange={(v) => setUI({ quality: v })} />} />
      <KV k="Reduced motion" v={<Seg label="Reduced motion" value={ui.reducedMotion ? 'on' : 'off'} options={[{ v: 'off', l: 'Off' }, { v: 'on', l: 'On' }]} onChange={(v) => setUI({ reducedMotion: v === 'on' })} />} />
      <KV k="Sound" v={<Seg label="Sound" value={String(ui.sound) as '0' | '1' | '2'} options={[{ v: '0', l: 'Off' }, { v: '1', l: 'Essential' }, { v: '2', l: 'Full' }]} onChange={(v) => setUI({ sound: Number(v) as 0 | 1 | 2 })} />} />
      <KV k="Volume" v={<input type="range" min={0} max={1} step={0.05} value={ui.volume} onChange={(e) => setUI({ volume: Number(e.target.value) })} aria-label="Volume" />} />
      <Btn
        variant="danger"
        onClick={() => {
          if (confirm('Reset all workspaces to their seeded state? Local changes will be lost.')) resetAll()
        }}
      >
        Reset all local data
      </Btn>
    </Panel>
  )
}

function NewWorkspace() {
  const addWorkspace = useStore((s) => s.addWorkspace)
  const [name, setName] = useState('')
  const [opening, setOpening] = useState('100000')
  const [reserve, setReserve] = useState('20000')
  const today = new Date().toISOString().slice(0, 10)
  return (
    <Panel kicker="Multiple workspaces" title="Create an empty workspace" icon={<Plus size={18} />}>
      <Note>Starts with an opening balance only. Unknown future flows stay unknown (never zero) until you add or import them.</Note>
      <input aria-label="Business name" placeholder="Business name" value={name} onChange={(e) => setName(e.target.value)} className="rounded-lg border border-line bg-bg px-2 py-1.5 text-[12.5px]" />
      <div className="grid grid-cols-2 gap-2 text-[12px]">
        <label className="flex flex-col gap-1">
          Opening balance
          <input value={opening} onChange={(e) => setOpening(e.target.value)} inputMode="decimal" className="rounded-lg border border-line bg-bg px-2 py-1.5" />
        </label>
        <label className="flex flex-col gap-1">
          Minimum reserve
          <input value={reserve} onChange={(e) => setReserve(e.target.value)} inputMode="decimal" className="rounded-lg border border-line bg-bg px-2 py-1.5" />
        </label>
      </div>
      <Btn
        variant="primary"
        disabled={!name.trim()}
        onClick={() => {
          const id = `ws-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${Date.now().toString(36).slice(-4)}`
          const s = blankState(id, name.trim(), Math.round(Number(opening) * 100), Math.round(Number(reserve) * 100), today)
          addWorkspace(s)
        }}
      >
        Create workspace
      </Btn>
    </Panel>
  )
}

function blankState(id: string, name: string, opening: number, reserve: number, asOf: string): BusinessState {
  return {
    business: { id, name, code: id.slice(3, 9).toUpperCase(), sector: 'Unspecified', currency: 'EGP', timezone: 'Africa/Cairo', fiscalYearStartMonth: 1, asOf, horizonDays: 91, openingMinor: opening, accounts: [{ id: 'acc-1', name: 'Main account', bank: 'Owner entered', balanceMinor: opening, evidenceId: 'EV-OPEN' }], synthetic: false, note: 'Created by the owner. Add or import events to build the model.', mission: 'protect_cash' },
    policy: { version: 'POL-1', validFrom: asOf, reserveMinor: reserve, reserveSource: 'confirmed', maxSupplierDeferralDays: 14, protectCriticalSuppliers: true, debtLimitMinor: 0, allowFinancing: false, maxActionsPerPlan: null, effortCapacityHours: null, approvers: ['owner'], riskTolerance: 'medium', strategicGoals: [], growthIntent: false, robustScenarios: [], materialityMinor: Math.max(100000, Math.round(reserve / 10)), objectiveOrder: [] },
    counterparties: [],
    events: [],
    settlements: [],
    recurring: [],
    facilities: [],
    staffing: [],
    investments: [],
    leakage: [],
    evidence: [{ id: 'EV-OPEN', type: 'owner_confirmation', title: 'Opening balance entered by owner', provenance: 'Manual', receivedAt: asOf, freshness: 'current', confidence: 'moderate', rawHash: '', scope: 'finance' }],
    sources: [],
    history: [],
    planning: { label: 'None', revenueGrowthPctYear: 0, costInflationPctYear: 0, note: 'No planning assumptions — beyond known events the outlook is unknown.' },
  }
}
