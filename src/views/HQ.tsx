import { Bot, Mic, MicOff, Plug, Send, Users } from 'lucide-react'
import { useState } from 'react'
import { NavLink, useParams } from 'react-router'
import { ask, boardSteps, callTool, deterministicProvider, externalLLMProvider, SPECIALISTS, TOOLS, type AgentId, type BoardStep } from '../core/agents.ts'
import { usePaths } from '../state/derived.ts'
import { useStore, useWorkspace } from '../state/store.ts'
import { useT } from '../i18n.ts'
import { Btn, cx, KV, Note, Panel, Pill, Section } from '../ui/kit.tsx'

const TABS = [
  ['board', 'AI Board'],
  ['ask', 'Ask'],
  ['squad', 'Squad'],
  ['mcp', 'MCP'],
] as const
function HQNav() {
  return (
    <nav aria-label="AI Headquarters" className="mb-3 flex flex-wrap gap-1">
      {TABS.map(([k, l]) => (
        <NavLink key={k} to={`/hq/${k}`} className={({ isActive }) => cx('rounded-lg px-2 py-1 text-[11.5px] font-semibold', isActive ? 'bg-[#2f6bff] text-white' : 'text-mut hover:bg-white/5 hover:text-ink')}>
          {l}
        </NavLink>
      ))}
    </nav>
  )
}

export function HQRoute() {
  const { panel = 'board', id } = useParams()
  return (
    <div>
      <HQNav />
      {panel === 'agent' && id ? <Agent id={id as AgentId} /> : panel === 'ask' ? <Ask /> : panel === 'squad' ? <Squad /> : panel === 'mcp' ? <MCP /> : <Board />}
    </div>
  )
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function Board() {
  const t = useT()
  const { state, run } = usePaths()
  const mode = useStore((s) => s.ui.mode)
  const board = useStore((s) => s.board)
  const setBoard = useStore((s) => s.setBoard)
  const setAgent = useStore((s) => s.setAgent)
  const reduced = useStore((s) => s.ui.reducedMotion)
  const convene = async () => {
    if (!run) return
    const ctx = { state, run, mode }
    const plan = boardSteps(ctx)
    setBoard({ steps: [], running: true, index: 0, hash: run.snapshotHash })
    for (const s of SPECIALISTS) setAgent(s.id, 'idle', 'Walking to the boardroom')
    await sleep(reduced ? 50 : 1400)
    for (const p of plan) setAgent(p.agent, 'queued', p.label)
    const steps: BoardStep[] = []
    for (let i = 0; i < plan.length; i++) {
      const p = plan[i]
      setAgent(p.agent, 'running', p.label)
      await sleep(reduced ? 30 : 650)
      try {
        const res = p.run()
        steps.push(res)
        setAgent(p.agent, res.tool && !res.tool.ok ? 'error' : 'completed', res.tool ? `${res.tool.tool}: ${res.tool.summary}` : res.narration)
      } catch (e) {
        setAgent(p.agent, 'error', String(e))
      }
      setBoard({ steps: [...steps], index: i + 1 })
    }
    setBoard({ running: false })
  }
  const stale = board.hash && run && board.hash !== run.snapshotHash
  return (
    <Panel kicker="Mathematical AI Board · modules 23–24" title="Six specialists, one canonical model" icon={<Bot size={18} />}>
      <Note>Specialists call shared, schema-validated tools. The HiGHS solver result is authoritative; votes and opinions are advisory and never approve anything. Narration is deterministic (no live LLM). Step pacing is slowed for readability; each tool's own execution time is shown.</Note>
      <div className="grid grid-cols-2 gap-1.5">
        {SPECIALISTS.map((s) => (
          <AgentChip key={s.id} id={s.id} />
        ))}
      </div>
      <div className="flex gap-2">
        <Btn variant="primary" onClick={convene} disabled={!run || board.running}>
          {board.running ? 'Board in session…' : t('convene')}
        </Btn>
        {board.steps.length > 0 && !board.running && (
          <Btn
            onClick={() => {
              setBoard({ steps: [], index: 0, hash: null })
              for (const s of SPECIALISTS) setAgent(s.id, 'idle', 'Back at workstation')
            }}
          >
            Adjourn
          </Btn>
        )}
      </div>
      {stale && <Note tone="warn">The snapshot changed after this session — its conclusions are stale. Convene again.</Note>}
      <ol className="flex flex-col gap-2">
        {board.steps.map((st, i) => {
          const sp = SPECIALISTS.find((s) => s.id === st.agent)!
          return (
            <li key={i} className="rounded-xl border border-line p-2.5 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <b style={{ color: sp.color }}>{sp.name}</b>
                <Pill tone={st.kind === 'dissent' ? 'watch' : st.kind === 'solve' ? 'cyan' : st.kind === 'recommend' ? 'safe' : 'mut'}>{st.kind}</Pill>
              </div>
              <div className="mt-1 leading-relaxed">{st.narration}</div>
              {st.tool && (
                <div className="mt-1 font-mono text-[10.5px] text-dim">
                  tool {st.tool.tool}({JSON.stringify(st.tool.input)}) · {st.tool.ok ? 'ok' : 'rejected'} · {st.tool.ms.toFixed(1)} ms · cites {st.tool.citations.slice(0, 5).join(', ') || '—'}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </Panel>
  )
}

function AgentChip({ id }: { id: AgentId }) {
  const sp = SPECIALISTS.find((s) => s.id === id)!
  const st = useStore((s) => s.agents[id])
  const lang = useStore((s) => s.ui.lang)
  return (
    <NavLink to={`/hq/agent/${id}`} className="flex items-center gap-2 rounded-lg border border-line px-2 py-1.5 hover:border-cyan/40">
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: sp.color }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] font-semibold">{lang === 'ar' ? sp.nameAr : sp.name}</span>
        <span className="block truncate text-[10.5px] text-mut">{st.state}</span>
      </span>
    </NavLink>
  )
}

function Agent({ id }: { id: AgentId }) {
  const sp = SPECIALISTS.find((s) => s.id === id)
  const st = useStore((s) => s.agents[id])
  const { state, run } = usePaths()
  const mode = useStore((s) => s.ui.mode)
  const setAgent = useStore((s) => s.setAgent)
  const [res, setRes] = useState<ReturnType<typeof callTool> | null>(null)
  if (!sp) return <Note>Unknown specialist.</Note>
  return (
    <Panel kicker="Specialist" title={sp.name} icon={<Bot size={18} />}>
      <div className="text-[12.5px] text-mut">{sp.role}</div>
      <KV k="Current state" v={<Pill tone={st.state === 'running' ? 'cyan' : st.state === 'completed' ? 'safe' : st.state === 'error' ? 'critical' : st.state === 'queued' ? 'watch' : 'mut'}>{st.state}</Pill>} />
      <Note>{st.task}</Note>
      <Section title="Authorized tools (shared registry)">
        <div className="flex flex-wrap gap-1.5">
          {sp.tools.map((tn) => (
            <Btn
              key={tn}
              onClick={() => {
                setAgent(id, 'running', `Running ${tn}`)
                const tool = TOOLS.find((x) => x.name === tn)!
                const input: Record<string, unknown> = {}
                for (const [k, d] of Object.entries(tool.input)) if (d.required) input[k] = d.type === 'number' ? 40 : (state.events[0]?.id ?? '')
                const r = callTool(tn, input, { state, run, mode })
                setRes(r)
                setAgent(id, r.ok ? 'completed' : 'error', `${tn}: ${r.summary}`)
              }}
            >
              {tn}
            </Btn>
          ))}
        </div>
      </Section>
      {res && (
        <Note tone={res.ok ? 'info' : 'err'}>
          {res.summary}
          <div className="mt-1 font-mono text-[10px]">cites {res.citations.slice(0, 8).join(', ')}</div>
        </Note>
      )}
    </Panel>
  )
}

const SUGGEST = ['Why is cash tight?', 'What are my best options?', 'What is owed to me?', 'What is missing or stale?', 'What if customers pay 14 days late?', 'How robust is the plan?', 'Can I afford payroll?', 'لماذا النقد ضيق؟']

type SR = { start(): void; stop(): void; lang: string; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onend: () => void }

function Ask() {
  const t = useT()
  const { state, run } = usePaths()
  const mode = useStore((s) => s.ui.mode)
  const asks = useStore((s) => s.asks)
  const addAsk = useStore((s) => s.addAsk)
  const setAgent = useStore((s) => s.setAgent)
  const ui = useStore((s) => s.ui)
  const setUI = useStore((s) => s.setUI)
  const [q, setQ] = useState('')
  const [mic, setMic] = useState(false)
  const go = (text: string) => {
    if (!text.trim()) return
    const a = ask(text, { state, run, mode })
    setAgent(a.agent, 'completed', `Answered: ${text}`)
    addAsk(a)
    setQ('')
  }
  const SRC = (window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition
  const listen = () => {
    if (!ui.voiceConsent || !SRC) return
    const r = new SRC()
    r.lang = ui.lang === 'ar' ? 'ar-EG' : 'en-US'
    r.onresult = (e) => go(e.results[0][0].transcript)
    r.onend = () => setMic(false)
    setMic(true)
    r.start()
  }
  return (
    <Panel kicker="Module 23 · one Ask interface" title={t('ask')} icon={<Send size={18} />}>
      <Note>
        Provider: <b>{deterministicProvider.label}</b>. {externalLLMProvider.label} — not configured; THIRVIVE never fabricates live LLM output. Answers cite record IDs and never change your numbers.
      </Note>
      <div className="flex flex-wrap gap-1.5">
        {SUGGEST.map((s) => (
          <Btn key={s} onClick={() => go(s)}>
            {s}
          </Btn>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          go(q)
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('askPh')} className="flex-1 rounded-lg border border-line bg-bg px-3 py-2 text-[13px]" aria-label={t('ask')} />
        <Btn type="submit" variant="primary">
          <Send size={14} />
        </Btn>
        <Btn onClick={ui.voiceConsent ? listen : () => setUI({ voiceConsent: confirm('Enable optional voice input? Audio is processed by your browser’s speech service only while the microphone indicator is on. Nothing is recorded by THIRVIVE.') })} aria-label={mic ? 'Microphone on' : 'Voice input'} aria-pressed={mic}>
          {mic ? <Mic size={14} className="text-critical" /> : <MicOff size={14} />}
        </Btn>
      </form>
      {mic && <Note tone="warn">Microphone is ON — listening.</Note>}
      {!SRC && ui.voiceConsent && <Note>Speech recognition is not available in this browser.</Note>}
      {[...asks].reverse().map((a, i) => {
        const sp = SPECIALISTS.find((s) => s.id === a.agent)!
        return (
          <div key={i} className="rounded-xl border border-line p-3 text-[12.5px]">
            <div className="font-bold">{a.question}</div>
            <div className="mt-1 leading-relaxed">{a.answer}</div>
            <div className="mt-1 text-[10.5px] text-dim">
              {sp.name} · intent {a.intent} · {a.calls.map((c) => `${c.tool} → ${c.citations.slice(0, 4).join(', ')}`).join(' | ')} · deterministic narration
            </div>
          </div>
        )
      })}
    </Panel>
  )
}

function Squad() {
  const ws = useWorkspace()
  const ui = useStore((s) => s.ui)
  const setUI = useStore((s) => s.setUI)
  const approvers = usePaths().state.policy.approvers
  return (
    <Panel kicker="Solo · Squad (prototype, local)" title={ui.squad ? 'Squad mode' : 'Solo mode'} icon={<Users size={18} />}>
      <div className="flex gap-2">
        <Btn variant={!ui.squad ? 'primary' : 'ghost'} onClick={() => setUI({ squad: false })}>
          Solo
        </Btn>
        <Btn variant={ui.squad ? 'primary' : 'ghost'} onClick={() => setUI({ squad: true })}>
          Squad
        </Btn>
      </div>
      <Note>Scoped invites, shared versioned scenarios, comments and advisory votes. Votes never approve. Local prototype only — production requires server-side tenant isolation and RBAC.</Note>
      <Section title="Members · act as (for permission testing)">
        {ws.members.map((m) => (
          <button key={m.id} onClick={() => setUI({ actor: m.id })} aria-pressed={ui.actor === m.id} className={cx('flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-start text-[12px]', ui.actor === m.id ? 'border-cyan/50 bg-cyan/[0.06]' : 'border-line')}>
            <span>
              <b>{m.name}</b>
              <span className="block text-[11px] text-mut">
                {m.role} · scopes {m.scopes.join(', ')}
              </span>
            </span>
            {approvers.includes(m.role) ? <Pill tone="safe">can approve</Pill> : <Pill>advisory</Pill>}
          </button>
        ))}
      </Section>
      <KV k="Shared scenarios" v={ws.scenarios.filter((s) => s.shared).length} />
      <KV k="Comments" v={ws.comments.length} />
      <KV k="Advisory votes" v={ws.votes.length} />
      <KV k="Voice" v={ui.voiceConsent ? 'opted in (mic only when indicator on)' : 'off — opt-in with consent'} />
    </Panel>
  )
}

function MCP() {
  const { state, run } = usePaths()
  const mode = useStore((s) => s.ui.mode)
  const [tool, setTool] = useState('get_cash_pressure')
  const [input, setInput] = useState('{}')
  const [out, setOut] = useState<string>('')
  const schema = TOOLS.find((x) => x.name === tool)!
  return (
    <Panel kicker="Module 36 · MCP / External AI Access (prototype)" title="Governed tool manifest" icon={<Plug size={18} />}>
      <Note>In-browser prototype of the MCP surface: only permitted, schema-validated tools — never raw database access. No network listener is opened; production exposure requires authentication and server-side authorization.</Note>
      <select value={tool} onChange={(e) => (setTool(e.target.value), setInput('{}'))} className="rounded-lg border border-line bg-bg px-2 py-1.5 text-[12px]" aria-label="Tool">
        {TOOLS.map((x) => (
          <option key={x.name} value={x.name}>
            {x.name} · {x.scope}
          </option>
        ))}
      </select>
      <pre className="rounded-lg border border-line bg-black/30 p-2 font-mono text-[10.5px] text-mut">{JSON.stringify({ name: schema.name, description: schema.description, scope: schema.scope, inputSchema: schema.input }, null, 2)}</pre>
      <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={3} className="rounded-lg border border-line bg-bg p-2 font-mono text-[11px]" aria-label="Tool input JSON" />
      <Btn
        variant="soft"
        onClick={() => {
          try {
            const r = callTool(tool, JSON.parse(input || '{}'), { state, run, mode })
            setOut(JSON.stringify({ ok: r.ok, summary: r.summary, citations: r.citations.slice(0, 12), ms: Math.round(r.ms * 10) / 10 }, null, 2))
          } catch (e) {
            setOut(`Invalid JSON: ${(e as Error).message}`)
          }
        }}
      >
        Invoke
      </Btn>
      {out && <pre className="max-h-60 overflow-auto rounded-lg border border-line bg-black/30 p-2 font-mono text-[10.5px]">{out}</pre>}
    </Panel>
  )
}
