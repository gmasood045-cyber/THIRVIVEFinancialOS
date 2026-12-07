import { Building2, CircleCheck, CircleDashed, Coins, Scissors, Shield, Target, TrendingDown, UserPlus } from 'lucide-react'
import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { evaluateMission, MISSIONS } from '../core/missions.ts'
import type { MissionId } from '../core/types.ts'
import { selectPlan } from '../state/ops.ts'
import { useRun, useStore, useWorkspace } from '../state/store.ts'
import { Bar, Btn, cx, Note, Panel, Pill, Section, statusTone, useFmt } from '../ui/kit.tsx'

const ICON = { shield: Shield, coins: Coins, scissors: Scissors, 'user-plus': UserPlus, building: Building2, 'trending-down': TrendingDown } as const

export default function MissionsPage() {
  const { id } = useParams()
  const ws = useWorkspace()
  const run = useRun()
  const f = useFmt()
  const order = useStore((s) => s.order)
  const all = useStore((s) => s.workspaces)
  const evals = useMemo(() => MISSIONS.map((m) => evaluateMission(m.id, ws, run)), [ws, run])
  const focus = evals.find((e) => e.id === id) ?? evals.find((e) => e.detected) ?? evals[0]
  return (
    <div className="mx-auto flex min-w-0 max-w-6xl flex-col gap-5 *:min-w-0">
      <Panel kicker={`Missions · ${ws.name}`} title="Six data-driven missions" icon={<Target size={18} />}>
        <Note>Applicability, objective and completion come from the canonical model, the CORE run and verified outcomes. A mission is achieved only on independent evidence — never because a plan was selected or an action was sent.</Note>
      </Panel>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {evals.map((e) => {
          const def = MISSIONS.find((m) => m.id === e.id)!
          const I = ICON[def.icon as keyof typeof ICON] ?? Target
          return (
            <Link key={e.id} to={`/missions/${e.id}`} aria-current={focus.id === e.id ? 'page' : undefined} className={cx('rounded-2xl border p-4 transition hover:border-cyan/40', focus.id === e.id ? 'border-cyan/50 bg-cyan/[0.05]' : 'border-line bg-white/[0.02]', !e.applicable && 'opacity-60')}>
              <div className="flex items-start justify-between gap-2">
                <I size={20} className="text-cyan" />
                <div className="flex gap-1">
                  {e.detected && <Pill tone="cyan">detected</Pill>}
                  {e.status !== 'detected' && <Pill tone={statusTone(e.status.replace('_', ' '))}>{e.status.replace('_', ' ')}</Pill>}
                </div>
              </div>
              <div className="mt-2 text-[15px] font-bold">{def.title}</div>
              <div className="text-[12px] text-mut">{def.question}</div>
              <div className="mt-2 text-[11.5px] leading-relaxed text-dim">{e.reason}</div>
            </Link>
          )
        })}
      </div>
      <div className="grid gap-5 *:min-w-0 lg:grid-cols-[1.3fr_1fr]">
        <Panel kicker="Mission detail" title={focus.title}>
          <Section title="Success condition">
            <div className="text-[13px]">{focus.successCondition}</div>
          </Section>
          <Section title="Progress">
            {focus.progress.map((p, i) => (
              <div key={i} className="flex flex-col gap-1">
                <div className="flex justify-between text-[12px]">
                  <span className="text-mut">{p.label}</span>
                  <b>
                    {f.money(p.value)} {p.target !== null && <span className="text-mut">/ {f.money(p.target)}</span>}
                  </b>
                </div>
                {p.value !== null && p.target !== null && p.target > 0 && <Bar value={Math.max(0, p.value)} max={p.target} tone={p.value >= p.target ? 'safe' : 'watch'} />}
              </div>
            ))}
          </Section>
          <Section title="Milestones (evidence-based)">
            <ol className="flex flex-col gap-1.5">
              {focus.milestones.map((m, i) => (
                <li key={i} className="flex gap-2 text-[12.5px]">
                  {m.done ? <CircleCheck size={16} className="mt-0.5 shrink-0 text-safe" /> : <CircleDashed size={16} className="mt-0.5 shrink-0 text-dim" />}
                  <span>
                    {m.label}
                    {m.evidence && <span className="block text-[11px] text-dim">{m.evidence}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </Section>
          <div className="flex flex-wrap gap-2">
            <Link to="/lab">
              <Btn variant="soft">Open Decision Lab</Btn>
            </Link>
            {focus.detected && run && run.primary.codes.length > 0 && (
              <Btn variant="primary" onClick={() => selectPlan()}>
                Select CORE plan {run.primary.codes.join('+')}
              </Btn>
            )}
          </div>
          {focus.status === 'target_unmet' && <Note tone="warn">The selected plan does not meet the target. THIRVIVE reports the best diagnostic and the remaining gap — it does not declare success.</Note>}
        </Panel>
        <Panel kicker="Across workspaces" title="Where each mission applies">
          <div className="overflow-x-auto">
            <table className="w-full text-[11.5px]">
              <thead className="text-mut">
                <tr>
                  <th className="py-1 text-start">Workspace</th>
                  {MISSIONS.map((m) => (
                    <th key={m.id} className="px-1 py-1 text-center" title={m.title}>
                      {m.title.split(' ').slice(-1)[0]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {order.map((wid) => (
                  <tr key={wid} className="border-t border-line">
                    <td className="py-1.5 pe-2 font-semibold">{all[wid].name}</td>
                    {MISSIONS.map((m) => {
                      const e = evaluateMission(m.id as MissionId, all[wid], wid === ws.id ? run : null)
                      return (
                        <td key={m.id} className="text-center" title={e.reason}>
                          {e.applicable ? <span className="text-safe">●</span> : <span className="text-dim">○</span>}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-[11px] text-dim">● applicable from data · ○ not applicable (hover for reason)</div>
        </Panel>
      </div>
    </div>
  )
}
