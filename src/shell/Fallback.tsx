import { AlertTriangle } from 'lucide-react'
import { useT } from '../i18n.ts'
import { LEVEL_COLOR, usePaths, worldModel } from '../state/derived.ts'
import { useStore } from '../state/store.ts'
import { useFmt } from '../ui/kit.tsx'
import { DISTRICT_ICON } from '../world/Labels.tsx'

/** WebGL-disabled Cash World: the same districts, values and statuses as an accessible grid. */
export default function Fallback() {
  const t = useT()
  const f = useFmt()
  const { base, state, run } = usePaths()
  const ui = useStore((s) => s.ui)
  const select = useStore((s) => s.select)
  const wm = worldModel(state, base, ui.day, run, false)
  return (
    <div className="absolute inset-0 overflow-auto bg-[radial-gradient(ellipse_at_top,#14345a,#081726)] px-4 pb-48 pt-44 lg:ps-[240px] lg:pe-[410px]">
      <div className="mb-3 flex items-center gap-2 rounded-xl border border-watch/30 bg-watch/10 px-3 py-2 text-[12.5px] text-[#f3d79a]" role="status">
        <AlertTriangle size={15} /> {t('noWebgl')}
      </div>
      <button onClick={() => select({ kind: 'core' })} className="glass mb-3 w-full rounded-2xl p-4 text-start">
        <div className="text-[11px] uppercase tracking-wider text-mut">{t('core')}</div>
        <div className="text-[26px] font-extrabold" style={{ color: LEVEL_COLOR[wm.core.level] }}>
          {f.money(wm.core.cash)}
        </div>
        <div className="text-[12px] text-mut">
          {t('reserve')} {f.money(wm.core.reserve)} · {t('projectedLow')} {f.money(wm.core.low)} D{wm.core.lowDay}
        </div>
      </button>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {wm.districts.map((d) => {
          const Icon = DISTRICT_ICON[d.id]
          return (
            <li key={d.id}>
              <button onClick={() => select({ kind: 'district', id: d.id })} className="glass flex w-full items-center gap-3 rounded-xl p-3 text-start">
                <Icon size={18} style={{ color: LEVEL_COLOR[d.level] }} />
                <span className="min-w-0">
                  <span className="block text-[13px] font-bold">{ui.lang === 'ar' ? d.nameAr : d.name}</span>
                  <span className="block text-[12px]">{d.value === null ? (['evidence', 'depot', 'hq', 'lab'].includes(d.id) ? '' : t('notModeled')) : `${d.sign}${f.money(d.value)}`}</span>
                  <span className="block text-[11px] text-mut">{d.sub}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
