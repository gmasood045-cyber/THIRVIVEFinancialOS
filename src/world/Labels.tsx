import { ScreenLabel } from './ScreenLabel.tsx'
import { Bot, Coins, Factory, FlaskConical, Landmark, LifeBuoy, Package, ShieldCheck, TriangleAlert, Truck, Users, Wallet } from 'lucide-react'
import type { DistrictId } from '../core/types.ts'
import { fmtMoney } from '../core/util.ts'
import { LEVEL_COLOR, type DistrictVM } from '../state/derived.ts'
import { ANCHOR, LABEL_Y } from './layout.ts'

export const DISTRICT_ICON: Record<DistrictId, typeof Users> = { core: Coins, customers: Users, suppliers: Truck, operations: Factory, payroll: Wallet, funding: Landmark, recovery: LifeBuoy, evidence: ShieldCheck, depot: Package, hq: Bot, lab: FlaskConical }

export default function Labels({ districts, lang, onSelect, selected, compact, hide }: { districts: DistrictVM[]; lang: 'en' | 'ar'; onSelect: (d: DistrictId) => void; selected: DistrictId | null; compact: boolean; hide: boolean }) {
  if (hide) return null
  return (
    <>
      {districts.map((d) => {
        const [x, z] = ANCHOR[d.id]
        const Icon = DISTRICT_ICON[d.id]
        const c = LEVEL_COLOR[d.level]
        return (
          <ScreenLabel key={d.id} position={[x, LABEL_Y[d.id], z]} zIndexRange={[18, 4]}>
            <button type="button" className={`tw-card ${compact ? 'is-compact' : ''} ${selected === d.id ? 'is-selected' : ''}`} onClick={() => onSelect(d.id)} aria-label={`${lang === 'ar' ? d.nameAr : d.name}: ${d.value === null ? 'unknown' : fmtMoney(d.value)}`} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
              <span className="tw-card-ic" style={{ color: c, borderColor: `${c}55` }}>
                <Icon size={compact ? 13 : 16} strokeWidth={2} />
              </span>
              <span className="tw-card-body">
                <span className="tw-card-name">{lang === 'ar' ? d.nameAr : d.name}</span>
                {!compact && (
                  <>
                    <span className="tw-card-val" style={{ color: d.value === null ? '#8ea3c0' : d.sign === '−' ? '#ffb27a' : '#5ff0c0' }}>
                      {d.value === null ? (['evidence', 'depot', 'hq', 'lab'].includes(d.id) ? '' : lang === 'ar' ? 'غير منمذج' : 'Not modeled') : `${d.sign}${fmtMoney(d.value, { compact: true, locale: lang })}`}
                    </span>
                    <span className="tw-card-sub">{d.sub}</span>
                  </>
                )}
              </span>
              {d.atRisk > 0 && <TriangleAlert className="tw-card-warn" size={14} />}
            </button>
          </ScreenLabel>
        )
      })}
    </>
  )
}
