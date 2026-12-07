import { balanceOn } from '../core/cash.ts'
import { districtName, usePaths } from '../state/derived.ts'
import { useStore } from '../state/store.ts'
import { Pill, Table, useFmt } from '../ui/kit.tsx'

/** Accessible table view of every counted cash line (equivalent to the 3D packets). */
export default function TableOverlay() {
  const { base } = usePaths()
  const f = useFmt()
  const lang = useStore((s) => s.ui.lang)
  const select = useStore((s) => s.select)
  const rows = base.lines.filter((l) => l.day >= 1 && l.day <= base.horizon).sort((a, b) => a.day - b.day)
  return (
    <div className="glass pointer-events-auto max-h-[46vh] overflow-auto rounded-2xl p-3">
      <Table
        caption="Cash lines on the current path"
        head={['Day', 'Date', 'Event', 'District', 'Amount', 'State', 'Balance after']}
        rows={rows.map((l) => [
          `D${l.day}`,
          f.date(l.date),
          <button key="b" className="text-cyan underline-offset-2 hover:underline" onClick={() => select({ kind: 'line', id: l.id })}>
            {l.eventId ?? l.id}
          </button>,
          districtName(l.district, lang),
          <span key="a" className={l.amountMinor > 0 ? 'text-[#5ff0c0]' : 'text-[#ffb27a]'}>{f.money(l.amountMinor, { sign: true })}</span>,
          <Pill key="s" tone={l.state === 'actual' ? 'safe' : l.state === 'committed' ? 'cyan' : 'watch'}>{l.state}</Pill>,
          f.money(balanceOn(base, l.day)),
        ])}
      />
    </div>
  )
}
