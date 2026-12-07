import { Boxes, CheckCircle2, FileClock, Hash, History, Inbox, Landmark, ListChecks, Send, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { NavLink, useParams } from 'react-router'
import { remainingOf } from '../core/cash.ts'
import { current, verifyAuditChain, type Action, type BankReceipt } from '../core/governance.ts'
import * as ops from '../state/ops.ts'
import { useStore, useWorkspace } from '../state/store.ts'
import { Btn, cx, KV, Note, Panel, Pill, Section, statusTone, Table, useFmt } from '../ui/kit.tsx'

const TABS = [
  ['actions', 'Action Depot', ListChecks],
  ['outcomes', 'Outcomes', Landmark],
  ['register', 'Decision Register', FileClock],
  ['learning', 'Verified Memory', CheckCircle2],
  ['outbox', 'Outbox', Inbox],
  ['audit', 'Audit & Replay', ShieldCheck],
] as const

export default function OpsPage() {
  const { panel = 'actions' } = useParams()
  return (
    <div className="mx-auto flex min-w-0 max-w-6xl flex-col gap-4 *:min-w-0">
      <Panel kicker="Decision Operations" title="SEE → UNDERSTAND → DECIDE → APPROVE → EXECUTE → VERIFY → LEARN → RE-OPTIMIZE" icon={<Boxes size={18} />}>
        <nav aria-label="Operations" className="flex flex-wrap gap-1">
          {TABS.map(([k, l, I]) => (
            <NavLink key={k} to={`/ops/${k}`} className={({ isActive }) => cx('inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold', isActive || (panel === k && k === 'actions') ? 'bg-[#2f6bff] text-white' : 'text-mut hover:bg-white/5 hover:text-ink')}>
              <I size={14} />
              {l}
            </NavLink>
          ))}
        </nav>
      </Panel>
      {panel === 'outcomes' ? <Outcomes /> : panel === 'register' ? <Register /> : panel === 'learning' ? <Learning /> : panel === 'outbox' ? <Outbox /> : panel === 'audit' ? <Audit /> : <Actions />}
    </div>
  )
}

function Actions() {
  const ws = useWorkspace()
  const f = useFmt()
  const actor = useStore((s) => s.ui.actor)
  const plan = ws.plans.filter((p) => p.status !== 'superseded').pop()
  const [open, setOpen] = useState<string | null>(null)
  const list = [...ws.actions].reverse()
  return (
    <div className="grid gap-4 *:min-w-0 lg:grid-cols-[1fr_1.1fr]">
      <Panel kicker="Current plan" title={plan ? `${plan.id} · ${plan.codes.join('+') || 'no action'}` : 'No plan selected'}>
        {!plan && <Note>Select a plan in the Decision Lab (or Missions). Actions are drafted from the exact plan, with a payload hash.</Note>}
        {plan && (
          <>
            <KV k="Status" v={<Pill tone={plan.status === 'selected' ? 'safe' : 'watch'}>{plan.status.replace('_', ' ')}</Pill>} />
            <KV k="Kind" v={plan.kind === 'strict' ? 'Strict optimum' : 'Diagnostic (target unmet)'} />
            <KV k="Built on snapshot" v={`v${plan.snapshotVersion} · ${plan.snapshotHash.slice(0, 12)}`} mono />
            <KV k="Projected low (conditional)" v={f.money(plan.metrics.low)} />
            {plan.staleReason && <Note tone="warn">Needs Refresh: {plan.staleReason}</Note>}
          </>
        )}
        <Note>Acting as <b>{ws.members.find((m) => m.id === actor)?.name}</b> ({ws.members.find((m) => m.id === actor)?.role}). Switch in AI HQ → Squad to test permissions. Approvals bind to the payload hash and the snapshot.</Note>
      </Panel>
      <Panel kicker="Action Depot" title={`${ws.actions.length} action(s)`}>
        {list.map((a) => (
          <ActionCard key={a.id} a={a} open={open === a.id} onToggle={() => setOpen(open === a.id ? null : a.id)} />
        ))}
        {!list.length && <Note>No actions yet.</Note>}
      </Panel>
    </div>
  )
}

function ActionCard({ a, open, onToggle }: { a: Action; open: boolean; onToggle: () => void }) {
  const ws = useWorkspace()
  const f = useFmt()
  const [amt, setAmt] = useState(String(a.payload.amountMinor / 100))
  const [date, setDate] = useState(a.payload.effectiveDate)
  const ap = ws.approvals.filter((x) => x.actionId === a.id).pop()
  const steps = ['draft', 'ready', 'approved', 'executed'] as const
  const idx = a.status === 'executing' ? 2 : steps.indexOf(a.status as (typeof steps)[number])
  return (
    <div className="rounded-xl border border-line p-3 text-[12.5px]">
      <button onClick={onToggle} aria-expanded={open} className="flex w-full items-start justify-between gap-2 text-start">
        <span>
          <b>
            {a.id} · {a.code}
          </b>{' '}
          <span className="text-mut">{a.payload.subject}</span>
        </span>
        <Pill tone={statusTone(a.status)}>{a.status}</Pill>
      </button>
      <ol className="mt-2 flex items-center gap-1" aria-label="Lifecycle">
        {steps.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-1">
            <span className={cx('h-1.5 flex-1 rounded-full', i <= idx && a.status !== 'invalidated' ? 'bg-cyan' : 'bg-white/10')} />
            <span className={cx('text-[10px] uppercase', i <= idx ? 'text-cyan' : 'text-dim')}>{s}</span>
          </li>
        ))}
      </ol>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {a.status === 'draft' && <Btn onClick={() => ops.act(a.id, 'ready')}>Mark ready</Btn>}
        {a.status === 'ready' && (
          <Btn variant="primary" onClick={() => ops.act(a.id, 'approved')}>
            Approve exact payload
          </Btn>
        )}
        {a.status === 'approved' && (
          <Btn variant="soft" onClick={() => ops.execute(a.id)}>
            <Send size={13} /> Execute (prototype channel)
          </Btn>
        )}
      </div>
      {open && (
        <div className="mt-3 flex flex-col gap-2">
          <KV k="Recipient" v={`${a.payload.recipient.name} · ${a.payload.recipient.contact}`} />
          <KV k="Channel" v={a.payload.channel} />
          <KV k="Amount" v={f.money(a.payload.amountMinor)} />
          <KV k="Effective date" v={f.date(a.payload.effectiveDate)} />
          <KV k="Payload hash" v={<span className="inline-flex items-center gap-1"><Hash size={11} />{a.payloadHash.slice(0, 16)}</span>} mono />
          <KV k="Approval" v={ap ? `${ap.id} by ${ap.approver} · ${ap.valid ? 'valid' : `invalid: ${ap.invalidatedReason}`}` : 'none'} />
          <pre className="whitespace-pre-wrap rounded-lg border border-line bg-black/30 p-2 text-[11.5px]">{a.payload.body}</pre>
          <div className="text-[11px] text-dim">Discloses: {a.payload.disclosure.join(', ') || 'internal only'} · Reason: {a.payload.reason}</div>
          {(a.status === 'draft' || a.status === 'ready' || a.status === 'approved') && (
            <Section title="Revise payload (invalidates approval)">
              <div className="flex flex-wrap gap-2">
                <input aria-label="Amount" value={amt} onChange={(e) => setAmt(e.target.value)} className="w-28 rounded-lg border border-line bg-bg px-2 py-1" inputMode="decimal" />
                <input aria-label="Effective date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-lg border border-line bg-bg px-2 py-1" />
                <Btn onClick={() => ops.editPayload(a.id, { amountMinor: Math.round(Number(amt) * 100), effectiveDate: date })}>Save revision</Btn>
              </div>
            </Section>
          )}
          <Section title="History">
            {a.history.map((h, i) => (
              <div key={i} className="text-[11px] text-mut">
                {h.at.slice(0, 16).replace('T', ' ')} · {h.from ?? '—'} → {h.to} · {h.by} {h.note && `· ${h.note}`}
              </div>
            ))}
          </Section>
        </div>
      )}
    </div>
  )
}

function Outcomes() {
  const ws = useWorkspace()
  const f = useFmt()
  const state = current(ws).state
  const open = state.events.filter((e) => e.direction === 'in' && !e.cancelled && remainingOf(state, e) > 0)
  const def = open.find((e) => e.reference === 'AR-A-49' || e.id === 'AR-A-49') ?? open[0]
  const [ref, setRef] = useState(def?.reference ?? def?.id ?? '')
  const [amount, setAmount] = useState('20000')
  const [date, setDate] = useState(def?.reference === 'AR-A-49' ? '2027-02-12' : (def?.dueDate ?? state.business.asOf))
  const [txn, setTxn] = useState('BANK-TXN-0001')
  const [last, setLast] = useState<string | null>(null)
  const target = open.find((e) => e.reference === ref || e.id === ref)
  const submit = () => {
    const r: BankReceipt = { bankTxnId: txn, date, amountMinor: Math.round(Number(amount) * 100), counterpartyName: state.counterparties.find((c) => c.id === target?.counterpartyId)?.name ?? '', reference: ref, direction: 'in' }
    const res = ops.receive(r)
    setLast(res.message)
  }
  return (
    <div className="grid gap-4 *:min-w-0 lg:grid-cols-[1fr_1.2fr]">
      <Panel kicker="Independent evidence" title="Synthetic bank receipt" icon={<Landmark size={18} />}>
        <Note>Executed ≠ achieved. Cash changes only when an independent bank receipt is reconciled. Idempotent by bank transaction ID; partial receipts leave the remainder outstanding; ambiguous matches go to review and are never counted twice.</Note>
        <label className="flex flex-col gap-1 text-[12px]">
          Invoice / reference
          <select value={ref} onChange={(e) => setRef(e.target.value)} className="w-full min-w-0 rounded-lg border border-line bg-bg px-2 py-1.5">
            {open.map((e) => (
              <option key={e.id} value={e.reference ?? e.id}>
                {e.reference ?? e.id} · {e.label} · remaining {f.money(remainingOf(state, e))}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-1 gap-2 text-[12px] sm:grid-cols-3">
          <label className="flex flex-col gap-1">
            Amount
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="rounded-lg border border-line bg-bg px-2 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">
            Value date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-lg border border-line bg-bg px-2 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">
            Bank txn ID
            <input value={txn} onChange={(e) => setTxn(e.target.value)} className="rounded-lg border border-line bg-bg px-2 py-1.5 font-mono" />
          </label>
        </div>
        <div className="flex gap-2">
          <Btn variant="primary" onClick={submit} disabled={!ref}>
            Post receipt
          </Btn>
          <Btn onClick={submit} title="Send the same bank transaction again">
            Replay same callback
          </Btn>
        </div>
        {last && <Note tone="info">{last}</Note>}
      </Panel>
      <Panel kicker="Outcomes" title={`${ws.outcomes.length} reconciled`}>
        <Table
          caption="Outcomes"
          head={['ID', 'Event', 'Planned', 'Verified', 'Remaining', 'Status']}
          rows={ws.outcomes.map((o) => [o.id, o.eventId, f.money(o.plannedMinor), f.money(o.actualMinor), f.money(o.remainingMinor), <Pill tone={statusTone(o.status)}>{o.status}</Pill>])}
        />
        {ws.outcomes.map((o) => (
          <div key={o.id} className="text-[11.5px] text-mut">
            {o.id}: {o.attribution}
          </div>
        ))}
        <Section title="Re-optimization log (N09)">
          {[...ws.reopt].reverse().slice(0, 8).map((r, i) => (
            <div key={i} className="rounded-lg border border-line p-2 text-[11.5px]">
              v{r.fromVersion} → v{r.toVersion} · {r.material ? <Pill tone="watch">material</Pill> : <Pill>minor</Pill>} {r.reasons.join('; ')}
              {r.invalidatedPlans.length > 0 && <div className="text-watch">Plans needing refresh: {r.invalidatedPlans.join(', ')} · approvals invalidated: {r.invalidatedApprovals.join(', ') || 'none'}</div>}
              {r.rejectedRuns.length > 0 && <div className="text-critical">Stale solver responses rejected: {r.rejectedRuns.length}</div>}
            </div>
          ))}
        </Section>
      </Panel>
    </div>
  )
}

function Register() {
  const ws = useWorkspace()
  const f = useFmt()
  return (
    <Panel kicker="Decision Register" title="Expected vs verified, per decision" icon={<FileClock size={18} />}>
      <Table caption="Decision register" head={['ID', 'Plan', 'Owner', 'Snapshot', 'Expected low', 'Verified', 'Remaining', 'Status']} rows={ws.register.map((d) => [d.id, d.planId, d.owner, `v${d.snapshotVersion}`, f.money(d.expected.low), f.money(d.actual?.verifiedMinor ?? null), f.money(d.actual?.remainingMinor ?? null), <Pill tone={statusTone(d.status)}>{d.status}</Pill>])} />
      {!ws.register.length && <Note>No decisions recorded yet.</Note>}
    </Panel>
  )
}

function Learning() {
  const ws = useWorkspace()
  const f = useFmt()
  return (
    <Panel kicker="N10 · Verified Memory" title="Learning only from verified outcomes" icon={<CheckCircle2 size={18} />}>
      <Note>Memory is written only when a receipt is reconciled against a related action. Unverified claims and executed-but-unpaid actions never update realization rates.</Note>
      <Table caption="Memory" head={['ID', 'Code', 'Counterparty', 'Planned', 'Verified', 'Realization', 'Days early']} rows={ws.memory.map((m) => [m.id, m.code, m.counterpartyId, f.money(m.plannedMinor), f.money(m.verifiedMinor), `${Math.round(m.realization * 100)}%`, m.daysEarly])} />
      {!ws.memory.length && <Note>Nothing verified yet.</Note>}
    </Panel>
  )
}

function Outbox() {
  const ws = useWorkspace()
  return (
    <Panel kicker="Prototype channel" title="Local outbox" icon={<Inbox size={18} />}>
      <Note tone="warn">No email, payment or bank instruction leaves THIRVIVE. Execution is simulated and recorded here.</Note>
      <Table caption="Outbox" head={['Action', 'Channel', 'At', 'Note']} rows={ws.outbox.map((o) => [o.actionId, o.channel, o.at.slice(0, 16).replace('T', ' '), o.note])} />
    </Panel>
  )
}

function Audit() {
  const ws = useWorkspace()
  const setUI = useStore((s) => s.setUI)
  const replay = useStore((s) => s.ui.replayVersion)
  const runs = useStore((s) => s.runs)
  const chain = verifyAuditChain(ws.audit)
  return (
    <div className="grid gap-4 *:min-w-0 lg:grid-cols-[1fr_1.3fr]">
      <Panel kicker="Replay" title="Frozen snapshots" icon={<History size={18} />}>
        <Note>Replay shows the exact snapshot and its CORE result as they were. Current changes never alter a replay.</Note>
        {[...ws.snapshots].reverse().map((s) => (
          <div key={s.version} className={cx('flex items-center justify-between gap-2 rounded-lg border p-2 text-[12px]', replay === s.version ? 'border-cyan/50' : 'border-line')}>
            <span>
              <b>v{s.version}</b> · {s.reason}
              <span className="block font-mono text-[10.5px] text-dim">
                {s.hash.slice(0, 16)} · {runs[s.hash] ? `run ${runs[s.hash].primary.label}` : 'no cached run'}
              </span>
            </span>
            <Btn onClick={() => setUI({ replayVersion: replay === s.version ? null : s.version, mode: 'safety' })} aria-pressed={replay === s.version}>
              {replay === s.version ? 'Exit' : 'Replay'}
            </Btn>
          </div>
        ))}
      </Panel>
      <Panel kicker="Hash-chained audit" title={chain.ok ? 'Chain verified' : `Chain broken at #${chain.brokenAt}`} icon={<ShieldCheck size={18} />}>
        <Pill tone={chain.ok ? 'safe' : 'critical'}>{chain.ok ? `${ws.audit.length} entries · intact` : 'tamper detected'}</Pill>
        <div className="flex max-h-[60vh] flex-col gap-1 overflow-y-auto">
          {[...ws.audit].reverse().map((e) => (
            <div key={e.seq} className="border-b border-line py-1 text-[11.5px]">
              <span className="text-dim">#{e.seq}</span> <b>{e.type}</b> · {e.actor} · {e.detail}
              <div className="font-mono text-[10px] text-dim">
                {e.at.slice(0, 19).replace('T', ' ')} · {e.hash.slice(0, 14)} ← {e.prevHash.slice(0, 10)}
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  )
}
