// Module 27 Economic Event Intelligence: raw → normalized → identity match → economic event → canonical object.
// CSV/XLSX rows become immutable SourceRecords; duplicates merge into one economic event; ambiguity goes to review.
import type { BusinessState, CashEvent, Category, Certainty, SourceRecord, SourceSystem } from './types.ts'
import { diffDays, hashOf } from './util.ts'

export function parseCSV(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let q = false
  const t = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (q) {
      if (ch === '"' && t[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') q = false
      else cell += ch
    } else if (ch === '"') q = true
    else if (ch === ',' || ch === ';' || ch === '\t') {
      row.push(cell.trim())
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++
      row.push(cell.trim())
      if (row.some((c) => c !== '')) rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  row.push(cell.trim())
  if (row.some((c) => c !== '')) rows.push(row)
  return rows
}

export interface NormalizedRow {
  sourceRowId: string
  date: string
  amountMinor: number
  direction: 'in' | 'out'
  counterparty: string
  reference: string
  category: Category
  certainty: Certainty
  label: string
  raw: Record<string, string | number | boolean | null>
  errors: string[]
}

const pick = (h: string[], names: string[]) => h.findIndex((x) => names.includes(x.toLowerCase().replace(/[^a-z_]/g, '')))
const normDate = (v: string): string | null => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v
  const m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  const n = Number(v)
  if (Number.isFinite(n) && n > 30000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10)
  return null
}
const CATS: Category[] = ['receivable', 'receipt', 'sales', 'payable', 'payroll', 'tax', 'rent', 'subscription', 'operating', 'discretionary', 'loan_repayment', 'financing', 'capex', 'other']

/** Map tabular rows (header + data) to normalized rows. Accepts the fixture's events.csv layout and common invoice exports. */
export function normalizeRows(table: (string | number | null)[][], system: SourceSystem): NormalizedRow[] {
  if (!table.length) return []
  const header = table[0].map((x) => String(x ?? ''))
  const iDate = pick(header, ['date', 'due_date', 'duedate', 'due'])
  const iAmt = pick(header, ['amount_egp', 'amount', 'value', 'total'])
  const iCp = pick(header, ['counterparty', 'customer', 'supplier', 'name', 'party'])
  const iRef = pick(header, ['id', 'reference', 'ref', 'invoice', 'invoice_no', 'economic_event_id'])
  const iKind = pick(header, ['kind', 'category', 'type'])
  const iCert = pick(header, ['certainty', 'status', 'evidence'])
  const iDir = pick(header, ['direction'])
  return table.slice(1).map((r, k) => {
    const errors: string[] = []
    const raw: Record<string, string | number | boolean | null> = {}
    header.forEach((h, i) => (raw[h || `col${i}`] = r[i] ?? null))
    const date = normDate(String(r[iDate] ?? ''))
    if (!date) errors.push('Missing or invalid date — held, not counted')
    const amt = Number(String(r[iAmt] ?? '').replace(/[, ]/g, ''))
    if (!Number.isFinite(amt) || amt === 0) errors.push('Missing or zero amount')
    const dirRaw = iDir >= 0 ? String(r[iDir]).toLowerCase() : ''
    const direction: 'in' | 'out' = dirRaw ? (dirRaw.startsWith('in') ? 'in' : 'out') : amt >= 0 ? 'in' : 'out'
    const kindRaw = iKind >= 0 ? String(r[iKind]).toLowerCase() : ''
    const category: Category = (CATS.find((c) => kindRaw.includes(c)) ?? (kindRaw === 'mandatory_operating' ? 'operating' : direction === 'in' ? 'receivable' : 'payable')) as Category
    const certRaw = iCert >= 0 ? String(r[iCert]).toLowerCase() : ''
    const certainty: Certainty = /uncertain|hope|assum/.test(certRaw) ? 'uncertain' : /likely|expected|pending/.test(certRaw) ? 'expected' : 'committed'
    const reference = iRef >= 0 ? String(r[iRef] ?? '') : ''
    const counterparty = iCp >= 0 ? String(r[iCp] ?? '') : ''
    return { sourceRowId: `${system}-${k + 1}`, date: date ?? '', amountMinor: Math.round(Math.abs(amt) * 100), direction, counterparty, reference, category, certainty, label: counterparty || reference || `${category} row ${k + 1}`, raw, errors }
  })
}

export interface IngestReport {
  added: string[]
  merged: string[]
  review: string[]
  rejected: string[]
  state: BusinessState
}

/** Identity resolution: same reference ⇒ same economic event (merge, never sum); near-duplicates ⇒ review. */
export function ingestRows(state: BusinessState, rows: NormalizedRow[], system: SourceSystem, receivedAt: string): IngestReport {
  const events = [...state.events]
  const sources: SourceRecord[] = [...state.sources]
  const counterparties = [...state.counterparties]
  const rep: IngestReport = { added: [], merged: [], review: [], rejected: [], state }
  for (const r of rows) {
    const rawHash = hashOf(r.raw)
    const id = `SRC-${system}-${rawHash.slice(0, 10)}`
    if (sources.some((s) => s.rawHash === rawHash)) {
      rep.merged.push(id)
      continue
    }
    const base = { id, system, receivedAt, rawHash, payload: { ...r.raw, amount_egp: (r.direction === 'in' ? 1 : -1) * (r.amountMinor / 100) } }
    if (r.errors.length) {
      sources.push({ ...base, match: 'rejected', economicEventId: null, rule: r.errors.join('; ') })
      rep.rejected.push(id)
      continue
    }
    const byRef = r.reference ? events.find((e) => e.id === r.reference || (e.reference && e.reference === r.reference)) : undefined
    if (byRef) {
      if (byRef.amountMinor === r.amountMinor && byRef.direction === r.direction) {
        const i = events.indexOf(byRef)
        events[i] = { ...byRef, sourceIds: [...byRef.sourceIds, id] }
        sources.push({ ...base, match: 'merged', economicEventId: byRef.id, rule: `Same reference ${r.reference}: one economic event, second representation merged` })
        rep.merged.push(id)
      } else {
        sources.push({ ...base, match: 'review', economicEventId: byRef.id, rule: `Reference ${r.reference} matches ${byRef.id} but amount/direction conflicts` })
        rep.review.push(id)
      }
      continue
    }
    const near = events.find((e) => !e.cancelled && e.direction === r.direction && e.amountMinor === r.amountMinor && Math.abs(diffDays(e.dueDate, r.date)) <= 10)
    if (near) {
      sources.push({ ...base, match: 'review', economicEventId: near.id, rule: `Same amount within 10 days of ${near.id} without a shared reference — possible duplicate` })
      rep.review.push(id)
      continue
    }
    let cp = counterparties.find((c) => c.name.toLowerCase() === r.counterparty.toLowerCase())
    if (!cp && r.counterparty) {
      cp = { id: `cp-${hashOf(r.counterparty).slice(0, 8)}`, name: r.counterparty, kind: r.direction === 'in' ? 'customer' : 'supplier' }
      counterparties.push(cp)
    }
    const eid = r.reference && !events.some((e) => e.id === r.reference) ? r.reference : `IMP-${rawHash.slice(0, 8)}`
    const ev: CashEvent = { id: eid, category: r.category, direction: r.direction, counterpartyId: cp?.id ?? 'unknown', label: r.label, reference: r.reference || undefined, amountMinor: r.amountMinor, currency: state.business.currency, dueDate: r.date, certainty: r.certainty, mandatory: ['payroll', 'tax', 'loan_repayment'].includes(r.category), evidenceIds: [], sourceIds: [id], changePaths: [] }
    events.push(ev)
    sources.push({ ...base, match: 'new', economicEventId: eid, rule: 'No matching economic event — new canonical record' })
    rep.added.push(eid)
  }
  rep.state = { ...state, events, sources, counterparties }
  return rep
}
