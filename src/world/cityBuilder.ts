// Procedural architecture (original geometry, deterministic seed). Produces merged geometry per
// (district, material) and instance transforms for trees, vehicles and street lights.
import * as THREE from 'three'
import type { DistrictId } from '../core/types.ts'
import { Batcher, boxUV, coolingTower, gableRoof } from './geom.ts'
import { CELLS, H_ROADS, lotsOf, rcx, rcz, rd, ROAD_W, rw, V_ROADS, type Rect } from './layout.ts'

export interface Inst {
  x: number
  y: number
  z: number
  ry: number
  s: number
  c?: number
}
export interface CityData {
  groups: { district: DistrictId | null; parts: { key: string; geometry: THREE.BufferGeometry }[] }[]
  ground: { key: string; geometry: THREE.BufferGeometry }[]
  trees: Inst[]
  cars: Inst[]
  trucks: Inst[]
  lamps: Inst[]
}

let s = 20270104
const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]
const CAR_COLORS = [0xe8eef6, 0x1d2430, 0xb8c2cf, 0x9a1f24, 0x2a5aa8, 0x3b3f46, 0xd6c7a1, 0x6f7a86, 0x0f3d2e]
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
const cyl = (r1: number, r2: number, h: number, n = 16) => new THREE.CylinderGeometry(r1, r2, h, n)

export function buildCity(): CityData {
  s = 20270104
  const batches = new Map<string, Batcher>()
  const B = (d: DistrictId | null) => {
    const k = d ?? 'filler'
    if (!batches.has(k)) batches.set(k, new Batcher())
    return batches.get(k)!
  }
  const ground = new Batcher()
  const trees: Inst[] = []
  const cars: Inst[] = []
  const trucks: Inst[] = []
  const lamps: Inst[] = []
  const tree = (x: number, z: number, sc = 1) => trees.push({ x, y: 0, z, ry: rnd() * 6.28, s: sc * (0.75 + rnd() * 0.5), c: rnd() })

  // ---------- roads, sidewalks, markings, lamps
  const roadSeg = (x0: number, z0: number, x1: number, z1: number) => {
    const horiz = z0 === z1
    const len = horiz ? x1 - x0 : z1 - z0
    const cx = (x0 + x1) / 2
    const cz = (z0 + z1) / 2
    ground.add('asphalt', boxUV(horiz ? len : ROAD_W, 0.1, horiz ? ROAD_W : len, 12, 12), cx, 0.05, cz)
    for (const side of [-1, 1]) {
      const o = side * (ROAD_W / 2 + 1)
      ground.add('walk', box(horiz ? len : 2, 0.28, horiz ? 2 : len), horiz ? cx : cx + o, 0.14, horiz ? cz + o : cz)
      ground.add('curb', box(horiz ? len : 0.2, 0.32, horiz ? 0.2 : len), horiz ? cx : cx + side * (ROAD_W / 2), 0.16, horiz ? cz + side * (ROAD_W / 2) : cz)
    }
    for (let t = 3; t < len - 3; t += 6) ground.add('marking', box(horiz ? 2.4 : 0.22, 0.02, horiz ? 0.22 : 2.4), horiz ? x0 + t : cx, 0.115, horiz ? cz : z0 + t)
    for (let t = 6; t < len - 4; t += 15) {
      const side = (Math.round(t / 15) % 2) * 2 - 1
      lamps.push({ x: horiz ? x0 + t : cx + side * (ROAD_W / 2 + 0.9), y: 0, z: horiz ? cz + side * (ROAD_W / 2 + 0.9) : z0 + t, ry: horiz ? (side > 0 ? Math.PI : 0) : side > 0 ? -Math.PI / 2 : Math.PI / 2, s: 1 })
      if (rnd() < 0.55) cars.push({ x: horiz ? x0 + t + 4 : cx + side * (ROAD_W / 2 - 1.1), y: 0, z: horiz ? cz + side * (ROAD_W / 2 - 1.1) : z0 + t + 4, ry: horiz ? 0 : Math.PI / 2, s: 1, c: pick(CAR_COLORS) })
    }
  }
  for (const [z, a, b] of H_ROADS) roadSeg(a, z, b, z)
  for (const [x, a, b] of V_ROADS) roadSeg(x, a, x, b)
  // crosswalks at intersections
  for (const [z] of H_ROADS)
    for (const [x] of V_ROADS)
      for (const k of [-1, 1])
        for (let i = -2; i <= 2; i++) {
          ground.add('marking', box(0.7, 0.02, 2.2), x + i * 1.3, 0.12, z + k * (ROAD_W / 2 + 2.6))
          ground.add('marking', box(2.2, 0.02, 0.7), x + k * (ROAD_W / 2 + 2.6), 0.12, z + i * 1.3)
        }

  // ---------- building archetypes
  const tower = (b: Batcher, x: number, z: number, w: number, d: number, h: number, style: 'glass' | 'conc' | 'concW', crown = false) => {
    const cw = style === 'glass' ? 25.6 : 18
    const ch = style === 'glass' ? 25.6 : 17
    const ox = Math.floor(rnd() * 8) / 8
    const oy = Math.floor(rnd() * 16) / 16
    b.add('conc', boxUV(w + 1.6, 4.2, d + 1.6, 18, 17), x, 2.1, z)
    b.add('lobby', box(w + 1.7, 2.2, d + 1.7), x, 1.5, z)
    const set = h > 34 && rnd() < 0.6
    const h1 = set ? h * 0.62 : h
    b.add(style, boxUV(w, h1 - 4.2, d, cw, ch, ox, oy), x, 4.2 + (h1 - 4.2) / 2, z)
    let top = h1
    let tw = w
    let td = d
    if (set) {
      tw = w * 0.74
      td = d * 0.74
      b.add('roof', box(w + 0.4, 0.5, d + 0.4), x, h1 + 0.25, z)
      b.add(style, boxUV(tw, h - h1, td, cw, ch, ox + 0.5, oy), x, h1 + (h - h1) / 2, z)
      top = h
    }
    b.add('roof', box(tw + 0.5, 0.6, td + 0.5), x, top + 0.3, z)
    b.add('parapet', box(tw + 0.6, 0.9, 0.3), x, top + 0.75, z + td / 2 + 0.1)
    b.add('parapet', box(tw + 0.6, 0.9, 0.3), x, top + 0.75, z - td / 2 - 0.1)
    for (let i = 0; i < 2 + Math.floor(rnd() * 3); i++) b.add('metal', box(1.6 + rnd() * 2, 1.2 + rnd(), 1.4 + rnd() * 1.6), x + (rnd() - 0.5) * tw * 0.6, top + 1.2, z + (rnd() - 0.5) * td * 0.6)
    if (crown) b.add('glowCyan', box(tw + 0.7, 0.35, td + 0.7), x, top - 1.2, z)
    if (h > 40) b.add('metal', cyl(0.12, 0.2, 7, 6), x + tw * 0.2, top + 4, z - td * 0.2)
  }
  const house = (b: Batcher, x: number, z: number, ry: number) => {
    const w = 5 + rnd() * 1.5
    const d = 4.2 + rnd() * 1
    const h = 3 + rnd() * 1.2
    b.add('house', boxUV(w, h, d, w, h), x, h / 2 + 0.1, z, ry)
    b.add(rnd() < 0.55 ? 'slate' : 'terra', gableRoof(w, d, 2 + rnd() * 0.6), x, h + 0.1, z, ry)
    b.add('house', box(0.7, 1.6, 0.7), x + Math.cos(ry) * w * 0.25, h + 1.6, z - Math.sin(ry) * w * 0.25)
    cars.push({ x: x + Math.sin(ry) * 4.2, y: 0, z: z + Math.cos(ry) * 4.2, ry: ry + Math.PI / 2, s: 0.95, c: pick(CAR_COLORS) })
  }
  const apartment = (b: Batcher, x: number, z: number, w: number, d: number, floors: number) => {
    const h = floors * 1.7
    b.add('concR', boxUV(w, h, d, 18, 17, Math.floor(rnd() * 6) / 6, 0), x, h / 2, z)
    for (let f = 1; f < floors; f++) b.add('walkLight', box(w * 0.9, 0.14, 0.9), x, f * 1.7, z + d / 2 + 0.45)
    b.add('roof', box(w + 0.4, 0.5, d + 0.4), x, h + 0.25, z)
    b.add('tank', cyl(0.9, 0.9, 1.6, 12), x + w * 0.25, h + 1.3, z)
  }
  const warehouse = (b: Batcher, x: number, z: number, w: number, d: number, h: number, facing: 1 | -1) => {
    b.add('rib', boxUV(w, h, d, 8, h), x, h / 2, z)
    b.add('roof', box(w + 0.6, 0.5, d + 0.6), x, h + 0.25, z)
    for (let i = 0; i < 4; i++) b.add('skylight', box(w * 0.18, 0.2, d * 0.5), x - w * 0.36 + i * w * 0.24, h + 0.55, z)
    const fz = z + facing * (d / 2 + 0.05)
    for (let t = -w / 2 + 4; t < w / 2 - 2; t += 5) {
      b.add('dark', box(3.2, 3.4, 0.2), x + t, 1.7, fz)
      b.add('glowWarm', box(3.4, 0.18, 0.3), x + t, 3.6, fz + facing * 0.1)
    }
    b.add('metal', box(w * 0.9, 0.2, 2.6), x, 4.2, fz + facing * 1.3)
    b.add('blueAccent', box(w + 0.1, 1, d + 0.1), x, h - 0.6, z)
  }
  const containers = (b: Batcher, x: number, z: number, n: number) => {
    for (let i = 0; i < n; i++) b.add(pick(['contRed', 'contBlue', 'contGray', 'contOrange']), box(6, 2.4, 2.4), x + (i % 3) * 6.4, 1.2 + Math.floor(i / 6) * 2.45, z + (Math.floor(i / 3) % 2) * 2.6)
  }
  const colonnade = (b: Batcher, x: number, z: number, w: number, h: number, fz: number, n: number) => {
    for (let i = 0; i < n; i++) b.add('stone', cyl(0.55, 0.62, h, 14), x - w / 2 + 1.5 + (i * (w - 3)) / (n - 1), 1.2 + h / 2, fz)
  }

  for (const cell of CELLS) {
    const lots = lotsOf(cell.col, cell.row)
    const b = B(cell.district)
    const urban = !['houses', 'park', 'marina'].includes(cell.kind)
    for (const r of lots) {
      ground.add(urban ? 'plaza' : 'grassLot', boxUV(rw(r), 0.2, rd(r), 16, 16), rcx(r), 0.1, rcz(r))
      if (!urban) continue
      for (let t = r.x0 + 3; t < r.x1; t += 9) {
        tree(t, r.z0 + 1.2, 0.7)
        tree(t, r.z1 - 1.2, 0.7)
      }
    }
    const L = lots[0]
    const x = rcx(L)
    const z = rcz(L)
    switch (cell.kind) {
      case 'towers': {
        const hs = [58, 44, 36, 50, 30, 40]
        for (let i = 0; i < 6; i++) tower(b, L.x0 + 9 + (i % 3) * 18, L.z0 + 8 + Math.floor(i / 3) * 18, 10 + rnd() * 3, 10 + rnd() * 2, hs[i], 'glass', i === 0)
        break
      }
      case 'commercial': {
        tower(b, L.x0 + 10, z - 4, 12, 12, 34, 'glass', true)
        tower(b, L.x0 + 28, z + 4, 11, 13, 26, 'concW')
        tower(b, L.x0 + 44, z - 2, 10, 10, 30, 'glass')
        b.add('lobby', box(16, 3, 6), L.x0 + 28, 1.5, L.z1 - 4)
        break
      }
      case 'offices': {
        for (const lt of lots) {
          const n = Math.max(1, Math.floor(rw(lt) / 14))
          for (let i = 0; i < n; i++) tower(b, lt.x0 + 7 + i * (rw(lt) - 12) / Math.max(1, n - 1 || 1), rcz(lt) + (rnd() - 0.5) * 3, 9 + rnd() * 3, Math.min(rd(lt) - 6, 9 + rnd() * 4), 12 + rnd() * 16, rnd() < 0.5 ? 'conc' : 'concW')
        }
        break
      }
      case 'apartments': {
        for (let i = 0; i < 4; i++) apartment(b, L.x0 + 7 + (i % 2) * 26, L.z0 + 8 + Math.floor(i / 2) * 17, 18, 8, 4 + Math.floor(rnd() * 4))
        for (let i = 0; i < 6; i++) tree(L.x0 + 4 + rnd() * rw(L), L.z0 + 15 + rnd() * 3)
        break
      }
      case 'houses': {
        for (let i = 0; i < 4; i++)
          for (let j = 0; j < 3; j++) {
            const hx = L.x0 + 6 + i * ((rw(L) - 10) / 3)
            const hz = L.z0 + 5 + j * ((rd(L) - 8) / 2)
            house(b, hx, hz, j === 2 ? Math.PI : 0)
            tree(hx + 3.5, hz + 2.2, 0.8)
          }
        break
      }
      case 'warehouses': {
        warehouse(b, x - 2, L.z0 + 7, rw(L) - 10, 11, 9, 1)
        warehouse(b, x + 2, L.z1 - 7, rw(L) - 14, 10, 8, -1)
        for (let i = 0; i < 4; i++) trucks.push({ x: L.x0 + 10 + i * 9, y: 0, z: z, ry: Math.PI / 2, s: 1, c: pick([0xd8453a, 0xf08a3c, 0xe8eef6, 0x2a5aa8]) })
        break
      }
      case 'logistics': {
        warehouse(b, x, L.z0 + 7, rw(L) - 8, 12, 10, 1)
        containers(b, L.x0 + 4, L.z1 - 9, 12)
        containers(b, L.x0 + 26, L.z1 - 9, 9)
        for (let i = 0; i < 3; i++) trucks.push({ x: L.x0 + 12 + i * 11, y: 0, z: z + 2, ry: -Math.PI / 2, s: 1, c: pick([0xd8453a, 0xe8eef6, 0x2a5aa8]) })
        b.add('metal', box(0.6, 12, 0.6), L.x1 - 4, 6, L.z1 - 4)
        b.add('contOrange', box(14, 0.8, 0.8), L.x1 - 9, 11.6, L.z1 - 4)
        break
      }
      case 'hangar': {
        const top = lots[0]
        const g = new THREE.CylinderGeometry(9, 9, 26, 24, 1, false, 0, Math.PI)
        g.rotateZ(Math.PI / 2)
        g.rotateY(Math.PI / 2)
        b.add('rib', g, rcx(top) - 4, 0.2, rcz(top), Math.PI / 2)
        b.add('dark', box(12, 7, 0.4), rcx(top) - 4, 3.6, rcz(top) + 13)
        b.add('glowWarm', box(13, 0.25, 0.5), rcx(top) - 4, 7.4, rcz(top) + 13.2)
        const bot = lots[1]
        tower(b, rcx(bot) - 8, rcz(bot), 14, 8, 9, 'concW')
        for (let i = 0; i < 3; i++) trucks.push({ x: rcx(bot) + 8 + i * 5, y: 0, z: rcz(bot) - 1, ry: 0, s: 0.8, c: 0xf2b134 })
        b.add('glowCyan', box(rw(top) - 4, 0.15, 0.4), rcx(top), 0.35, top.z1 - 1)
        break
      }
      case 'plant': {
        const [a, c2] = lots
        b.add('stone', coolingTower(9, 26), rcx(a) - 10, 0.2, rcz(a))
        b.add('stone', coolingTower(8, 23), rcx(a) + 10, 0.2, rcz(a) - 1)
        b.add('conc', boxUV(22, 12, 12, 18, 17), rcx(c2) - 4, 6, rcz(c2))
        b.add('glowWarm', box(22.2, 0.6, 12.2), rcx(c2) - 4, 9.5, rcz(c2))
        b.add('roof', box(22.6, 0.6, 12.6), rcx(c2) - 4, 12.3, rcz(c2))
        for (const [cx2, h] of [[rcx(c2) + 13, 34], [rcx(c2) + 18, 30]] as [number, number][])
          for (let k = 0; k < 6; k++) b.add(k % 2 ? 'red' : 'white', cyl(1.3 - k * 0.05, 1.35 - k * 0.05, h / 6, 16), cx2, (k + 0.5) * (h / 6), rcz(c2) - 2)
        b.add('metal', cyl(0.5, 0.5, 20, 8), rcx(c2) - 4, 13, rcz(c2) + 4, 0, 1, 1, 1, Math.PI / 2)
        break
      }
      case 'tanks': {
        for (let i = 0; i < 4; i++) b.add('tank', cyl(5, 5, 7, 24), L.x0 + 9 + i * 12, 3.5, L.z0 + 9)
        for (let i = 0; i < 4; i++) b.add('roof', cyl(5.1, 5.1, 0.4, 24), L.x0 + 9 + i * 12, 7.2, L.z0 + 9)
        b.add('metal', cyl(0.4, 0.4, rw(L) - 8, 8), x, 2, L.z0 + 16, 0, 1, 1, 1, 0)
        for (let i = 0; i < 6; i++) b.add('metal', box(2, 4, 2), L.x0 + 6 + i * 8, 2, L.z1 - 6)
        for (let i = 0; i < 6; i++) b.add('metal', cyl(0.15, 0.15, 9, 6), L.x0 + 6 + i * 8, 4.5, L.z1 - 9)
        break
      }
      case 'civic': {
        b.add('stone', box(34, 1.2, 20), x, 0.6, z)
        b.add('stone', box(31, 0.8, 18), x, 1.6, z)
        b.add('concW', boxUV(28, 9, 13, 18, 17), x, 6.5, z - 2)
        colonnade(b, x, z, 26, 8, z + 5.6, 8)
        b.add('stone', box(28, 1.6, 2.6), x, 10.5, z + 5.2)
        b.add('stone', gableRoof(2.8, 28, 3.5), x, 11.3, z + 5.2, Math.PI / 2)
        b.add('roof', box(28.6, 0.6, 13.6), x, 11.3, z - 2)
        tower(b, L.x1 - 7, L.z0 + 6, 9, 8, 18, 'conc')
        break
      }
      case 'bank': {
        const [wl, el] = lots
        b.add('stone', box(24, 1.2, 18), rcx(wl), 0.6, rcz(wl))
        b.add('concW', boxUV(20, 10, 13, 18, 17), rcx(wl), 6.2, rcz(wl) - 1)
        colonnade(b, rcx(wl), rcz(wl), 18, 8.6, rcz(wl) + 6.4, 6)
        b.add('stone', box(20, 1.4, 2.4), rcx(wl), 10.9, rcz(wl) + 6)
        b.add('stone', cyl(6.5, 6.5, 3, 32), rcx(wl), 12.5, rcz(wl) - 1)
        b.add('dome', new THREE.SphereGeometry(6.2, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), rcx(wl), 14, rcz(wl) - 1)
        b.add('stone', cyl(0.5, 0.8, 2.4, 10), rcx(wl), 21, rcz(wl) - 1)
        tower(b, rcx(el), rcz(el), 13, 12, 46, 'glass', true)
        break
      }
      case 'vault': {
        b.add('dark', box(26, 12, 18), x - 6, 6, z)
        for (let i = 0; i < 5; i++) b.add('glowCyan', box(0.25, 11, 18.2), x - 17 + i * 5.5, 6, z)
        b.add('glowCyan', box(26.3, 0.3, 18.3), x - 6, 11.6, z)
        for (let i = 0; i < 3; i++) b.add('dark', cyl(3, 3, 9, 20), L.x1 - 7, 4.5, L.z0 + 6 + i * 8)
        b.add('walkLight', box(rw(L), 1.8, 0.6), x, 0.9, L.z1 - 0.5)
        break
      }
      case 'hq': {
        b.add('glass', boxUV(18, 34, 16, 25.6, 25.6), x - 4, 17, z)
        b.add('glass', boxUV(26, 8, 18, 25.6, 25.6, 0.5, 0), x - 1, 38, z + 1)
        b.add('roof', box(26.5, 0.6, 18.5), x - 1, 42.3, z + 1)
        b.add('glowCyan', box(26.6, 0.4, 18.6), x - 1, 34, z + 1)
        const ring = new THREE.TorusGeometry(5, 0.35, 8, 48)
        ring.rotateX(Math.PI / 2)
        b.add('glowCyan', ring, x - 1, 44.5, z + 1)
        b.add('lobby', box(20, 3, 18), x - 4, 1.5, z)
        tower(b, L.x1 - 7, L.z1 - 7, 8, 8, 14, 'concW')
        break
      }
      case 'lab': {
        const [n0, s0] = lots
        b.add('stone', cyl(13, 14, 2, 40), rcx(n0) - 2, 1, rcz(n0) + 2)
        b.add('labGlass', new THREE.SphereGeometry(11, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), rcx(n0) - 2, 2, rcz(n0) + 2)
        const ring = new THREE.TorusGeometry(13.5, 0.3, 8, 64)
        ring.rotateX(Math.PI / 2)
        b.add('glowCyan', ring, rcx(n0) - 2, 2.2, rcz(n0) + 2)
        b.add('glowViolet', new THREE.IcosahedronGeometry(3.2, 1), rcx(n0) - 2, 7, rcz(n0) + 2)
        tower(b, rcx(s0) + 6, rcz(s0), 16, 9, 12, 'glass')
        break
      }
      case 'depot': {
        b.add('concW', boxUV(36, 7, 14, 18, 17), x - 4, 3.5, z - 3)
        b.add('roof', box(36.5, 0.5, 14.5), x - 4, 7.25, z - 3)
        for (let i = 0; i < 5; i++) {
          b.add('dark', box(5, 4.6, 0.2), x - 18 + i * 7, 2.3, z + 4.1)
          b.add('glowCyan', box(5.2, 0.2, 0.3), x - 18 + i * 7, 4.8, z + 4.2)
        }
        for (let i = 0; i < 4; i++) trucks.push({ x: x - 16 + i * 7, y: 0, z: z + 9, ry: 0, s: 0.62, c: 0xeef3fa })
        break
      }
      case 'park': {
        for (const lt of lots) {
          ground.add('path', box(rw(lt) - 4, 0.24, 2), rcx(lt), 0.22, rcz(lt))
          ground.add('path', box(2, 0.24, rd(lt) - 4), rcx(lt), 0.22, rcz(lt))
          for (let i = 0; i < 16; i++) tree(lt.x0 + 2 + rnd() * (rw(lt) - 4), lt.z0 + 2 + rnd() * (rd(lt) - 4), 1.1)
        }
        b.add('stone', cyl(4, 4.4, 0.8, 24), 0, 0.5, ROWS3(cell.row))
        b.add('water', cyl(3.4, 3.4, 0.9, 24), 0, 0.6, ROWS3(cell.row))
        b.add('stone', cyl(0.5, 0.7, 3, 10), 0, 1.6, ROWS3(cell.row))
        break
      }
      case 'marina': {
        ground.add('water', box(rw(L) + 6, 0.3, rd(L) * 0.55), x, 0.18, L.z1 - rd(L) * 0.27)
        for (let i = 0; i < 5; i++) {
          b.add('white', box(6, 1.2, 2.2), L.x0 + 8 + i * 9, 0.6, L.z1 - 5 - (i % 2) * 6)
          b.add('dark', box(2.4, 0.8, 1.6), L.x0 + 8 + i * 9, 1.6, L.z1 - 5 - (i % 2) * 6)
        }
        b.add('walkLight', box(rw(L), 0.4, 2), x, 0.3, L.z1 - rd(L) * 0.55)
        for (let i = 0; i < 3; i++) house(b, L.x0 + 8 + i * 16, L.z0 + 6, 0)
        break
      }
      case 'core':
        break
    }
  }
  // Cash Core plaza: concentric rings and spurs (the tower itself is a live component).
  const disc = new THREE.CylinderGeometry(19, 19, 0.3, 64)
  ground.add('plazaDark', disc, 0, 0.16, 0)
  const ring = new THREE.RingGeometry(14, 16.5, 64)
  ring.rotateX(-Math.PI / 2)
  ground.add('asphalt', ring, 0, 0.33, 0)
  for (const [sx, sz, w, d] of [[0, -18.5, ROAD_W, 7], [0, 18.5, ROAD_W, 7], [-24, 0, 16, ROAD_W], [24, 0, 16, ROAD_W]]) ground.add('asphalt', box(w, 0.1, d), sx, 0.2, sz)
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2
    if (Math.abs(Math.sin(a)) < 0.2 || Math.abs(Math.cos(a)) < 0.2) continue
    tree(Math.cos(a) * 26, Math.sin(a) * 18, 0.8)
  }
  const groups = [...batches.entries()].map(([k, bt]) => ({ district: k === 'filler' ? null : (k as DistrictId), parts: bt.build() }))
  return { groups, ground: ground.build(), trees, cars, trucks, lamps }
}

function ROWS3(row: number) {
  return row === 3 ? 44 : 88
}
export type { Rect }
