// Spatial architecture of Cash World: Cash Core at the center; districts on a 5×5 block grid with roads;
// financial pathways follow real road centerlines from each district to the Cash Core ring.
import type { DistrictId } from '../core/types.ts'

export const W = 320
export const D = 220
export const COLS = [-128, -64, 0, 64, 128]
export const ROWS = [-88, -44, 0, 44, 88]
export const ROAD_W = 7
export const H_ROADS: [number, number, number][] = [
  [-66, -160, 160],
  [-22, -160, 160],
  [22, -160, 160],
  [66, -160, 160],
  [0, -160, -32],
  [0, 32, 160],
]
export const V_ROADS: [number, number, number][] = [
  [-96, -110, 110],
  [-32, -110, 110],
  [32, -110, 110],
  [96, -110, 110],
  [0, -110, -22],
  [0, 22, 110],
]

export type CellKind = 'towers' | 'commercial' | 'offices' | 'warehouses' | 'logistics' | 'hangar' | 'core' | 'lab' | 'plant' | 'tanks' | 'apartments' | 'civic' | 'park' | 'depot' | 'houses' | 'marina' | 'hq' | 'bank' | 'vault'
export const CELLS: { col: number; row: number; kind: CellKind; district: DistrictId | null }[] = [
  { col: 0, row: 0, kind: 'houses', district: null },
  { col: 1, row: 0, kind: 'hq', district: 'hq' },
  { col: 2, row: 0, kind: 'bank', district: 'funding' },
  { col: 3, row: 0, kind: 'vault', district: 'evidence' },
  { col: 4, row: 0, kind: 'apartments', district: null },
  { col: 0, row: 1, kind: 'towers', district: 'customers' },
  { col: 1, row: 1, kind: 'commercial', district: 'customers' },
  { col: 2, row: 1, kind: 'offices', district: null },
  { col: 3, row: 1, kind: 'warehouses', district: 'suppliers' },
  { col: 4, row: 1, kind: 'logistics', district: 'suppliers' },
  { col: 0, row: 2, kind: 'hangar', district: 'recovery' },
  { col: 1, row: 2, kind: 'offices', district: null },
  { col: 2, row: 2, kind: 'core', district: 'core' },
  { col: 3, row: 2, kind: 'lab', district: 'lab' },
  { col: 4, row: 2, kind: 'plant', district: 'operations' },
  { col: 0, row: 3, kind: 'apartments', district: null },
  { col: 1, row: 3, kind: 'civic', district: 'payroll' },
  { col: 2, row: 3, kind: 'park', district: null },
  { col: 3, row: 3, kind: 'depot', district: 'depot' },
  { col: 4, row: 3, kind: 'tanks', district: 'operations' },
  { col: 0, row: 4, kind: 'houses', district: null },
  { col: 1, row: 4, kind: 'houses', district: null },
  { col: 2, row: 4, kind: 'park', district: null },
  { col: 3, row: 4, kind: 'houses', district: null },
  { col: 4, row: 4, kind: 'marina', district: null },
]

export interface Rect {
  x0: number
  x1: number
  z0: number
  z1: number
}
export const rw = (r: Rect) => r.x1 - r.x0
export const rd = (r: Rect) => r.z1 - r.z0
export const rcx = (r: Rect) => (r.x0 + r.x1) / 2
export const rcz = (r: Rect) => (r.z0 + r.z1) / 2

/** Buildable lots of a cell, split by the central boulevards. */
export function lotsOf(col: number, row: number): Rect[] {
  const cx = COLS[col]
  const cz = ROWS[row]
  const m = (edge: boolean) => (edge ? 4 : ROAD_W / 2 + 2.4)
  const r: Rect = { x0: cx - 32 + m(col === 0), x1: cx + 32 - m(col === 4), z0: cz - 22 + m(row === 0), z1: cz + 22 - m(row === 4) }
  if (col === 2 && row !== 2) return [{ ...r, x1: -m(false) }, { ...r, x0: m(false) }]
  if (row === 2 && col !== 2) return [{ ...r, z1: -m(false) }, { ...r, z0: m(false) }]
  return [r]
}

export const ANCHOR: Record<DistrictId, [number, number]> = {
  core: [0, 0],
  customers: [-96, -44],
  suppliers: [96, -44],
  operations: [128, 20],
  payroll: [-64, 44],
  funding: [0, -88],
  recovery: [-128, 0],
  evidence: [64, -88],
  depot: [64, 44],
  hq: [-64, -88],
  lab: [64, 0],
}
export const LABEL_Y: Record<DistrictId, number> = { core: 96, customers: 62, suppliers: 24, operations: 46, payroll: 30, funding: 40, recovery: 22, evidence: 26, depot: 18, hq: 48, lab: 30 }

/** Road-following routes from each district to the Cash Core ring (spur endpoints on the plaza). */
export const ROUTES: Partial<Record<DistrictId, [number, number][]>> = {
  customers: [[-80, -36], [-80, -22], [-32, -22], [-8, -22], [-5, -14]],
  suppliers: [[96, -36], [96, -22], [32, -22], [8, -22], [5, -14]],
  funding: [[0, -80], [0, -66], [0, -22], [0, -14]],
  evidence: [[64, -78], [64, -66], [32, -66], [32, -24], [12, -22], [8, -13]],
  hq: [[-64, -78], [-64, -66], [-32, -66], [-32, -24], [-12, -22], [-8, -13]],
  recovery: [[-120, 0], [-96, 0], [-32, 0], [-15, 0]],
  lab: [[56, -2], [32, -2], [15, -2]],
  operations: [[118, 8], [96, 8], [96, 2], [32, 2], [15, 2]],
  payroll: [[-64, 36], [-64, 22], [-32, 22], [-8, 22], [-5, 14]],
  depot: [[64, 36], [64, 22], [32, 22], [8, 22], [5, 14]],
}

export const FOCUS: Record<DistrictId, { pos: [number, number, number]; target: [number, number, number] }> = Object.fromEntries(
  (Object.keys(ANCHOR) as DistrictId[]).map((k) => {
    const [x, z] = ANCHOR[k]
    const h = k === 'core' ? 34 : 10
    return [k, { pos: [x + 58, h + 62, z + 88], target: [x, h, z] }]
  }),
) as Record<DistrictId, { pos: [number, number, number]; target: [number, number, number] }>
