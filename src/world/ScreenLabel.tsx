// Screen-space labels for 3D scenes without creating extra React roots.
// drei <Html> mounts a ReactDOM root per label inside the R3F reconciler, which logs
// "synchronously unmount a root" under React 19. Here the label content is tunnelled into the main
// DOM tree (<LabelLayer/>) and only its transform is updated each frame from the 3D anchor.
import { useFrame } from '@react-three/fiber'
import { useEffect, useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import * as THREE from 'three'
import { create } from 'zustand'

const useTunnel = create<{ items: Record<string, ReactNode> }>(() => ({ items: {} }))
const els = new Map<string, HTMLDivElement>()
/** Last projected screen position per label (for decluttering). */
const pos = new Map<string, { x: number; y: number; z: number; on: boolean }>()

export function ScreenLabel({ position = [0, 0, 0], children, zIndexRange = [20, 0], style, interactive = true }: { position?: [number, number, number]; children: ReactNode; zIndexRange?: [number, number]; style?: CSSProperties; interactive?: boolean }) {
  const id = useId()
  const anchor = useRef<THREE.Group>(null)
  const v = useRef(new THREE.Vector3())
  useLayoutEffect(() => {
    useTunnel.setState((s) => ({
      items: {
        ...s.items,
        [id]: (
          <div
            key={id}
            ref={(e) => {
              if (e) els.set(id, e)
              else els.delete(id)
            }}
            className="absolute"
            style={{ left: 0, top: 0, visibility: 'hidden', willChange: 'transform', pointerEvents: interactive ? 'auto' : 'none', ...style }}
          >
            {children}
          </div>
        ),
      },
    }))
  })
  useLayoutEffect(
    () => () =>
      useTunnel.setState((s) => {
        const items = { ...s.items }
        delete items[id]
        pos.delete(id)
        return { items }
      }),
    [id],
  )
  useFrame(({ camera, size }) => {
    const el = els.get(id)
    const g = anchor.current
    if (!el || !g) return
    g.getWorldPosition(v.current)
    const p = v.current.project(camera)
    const visible = p.z > -1 && p.z < 1 && Math.abs(p.x) < 1.15 && Math.abs(p.y) < 1.15
    el.style.visibility = visible ? 'visible' : 'hidden'
    if (!visible) {
      pos.set(id, { x: 0, y: 0, z: 1, on: false })
      return
    }
    const x = (p.x * 0.5 + 0.5) * size.width
    const y = (-p.y * 0.5 + 0.5) * size.height
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`
    const [hi, lo] = zIndexRange
    el.style.zIndex = String(Math.round(lo + (hi - lo) * (1 - (p.z + 1) / 2)))
    pos.set(id, { x, y, z: p.z, on: true })
  })
  return <group ref={anchor} position={position} />
}

/** Screen area not covered by the main UI (rail, KPI strip, inspector, dock). */
export function safeRect(): { l: number; r: number; t: number; b: number } | null {
  const main = document.getElementById('main')
  if (!main) return null
  const m = main.getBoundingClientRect()
  const a = document.querySelector('aside[aria-label="Inspector"]')?.getBoundingClientRect()
  const out = { l: m.left, r: m.right, t: m.top, b: m.bottom }
  if (a && a.width > 0) {
    if (a.width < m.width * 0.7) {
      if (a.left > m.left + m.width / 2) out.r = a.left
      else out.l = a.right
    } else out.b = Math.max(out.t + 80, a.top)
  }
  return out
}

/** DOM layer that hosts all ScreenLabels; place it as a sibling over the <Canvas> with the same size. */
export function LabelLayer() {
  const items = useTunnel((s) => s.items)
  const lineRef = useRef<SVGPathElement>(null)
  const dotRef = useRef<SVGPathElement>(null)
  useEffect(() => {
    // Greedy declutter: nearer labels keep their anchor; others are nudged vertically to a free slot.
    let raf = 0
    const offs = new Map<string, [number, number]>()
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const list = [...pos.entries()].filter(([, p]) => p.on).sort((a, b) => a[1].z - b[1].z)
      const placed: { l: number; r: number; t: number; b: number }[] = []
      const safe = safeRect()
      let lines = ''
      let dots = ''
      for (const [id, p] of list) {
        const el = els.get(id)
        if (!el || el.style.pointerEvents === 'none') continue
        const w = el.offsetWidth + 6
        const h = el.offsetHeight + 4
        const prev = offs.get(id) ?? [0, 0]
        const sy = h * 0.55
        const sx = w * 0.45
        const cands: [number, number][] = [prev, [0, 0]]
        for (let k = 1; k <= 4; k++) cands.push([0, k * sy], [0, -k * sy], [k * sx, 0], [-k * sx, 0], [k * sx, k * sy], [-k * sx, k * sy], [k * sx, -k * sy], [-k * sx, -k * sy])
        let best: [number, number] = [0, 0]
        for (const [dx, dy] of cands) {
          const r = { l: p.x + dx - w / 2, r: p.x + dx + w / 2, t: p.y + dy - h / 2, b: p.y + dy + h / 2 }
          const inside = !safe || (r.l >= safe.l && r.r <= safe.r && r.t >= safe.t && r.b <= safe.b) || (dx === 0 && dy === 0)
          if (inside && !placed.some((q) => r.l < q.r && r.r > q.l && r.t < q.b && r.b > q.t)) {
            best = [dx, dy]
            break
          }
        }
        const cur: [number, number] = [prev[0] + (best[0] - prev[0]) * 0.25, prev[1] + (best[1] - prev[1]) * 0.25]
        offs.set(id, cur)
        placed.push({ l: p.x + best[0] - w / 2, r: p.x + best[0] + w / 2, t: p.y + best[1] - h / 2, b: p.y + best[1] + h / 2 })
        el.style.translate = `${cur[0].toFixed(1)}px ${cur[1].toFixed(1)}px`
        if (Math.hypot(cur[0], cur[1]) > 16) {
          const ex = p.x + cur[0] - Math.sign(cur[0]) * Math.min(Math.abs(cur[0]), w / 2 - 6)
          const ey = p.y + cur[1] - Math.sign(cur[1]) * Math.min(Math.abs(cur[1]), h / 2 - 4)
          lines += `M${p.x.toFixed(1)} ${p.y.toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}`
          dots += `M${(p.x - 2.5).toFixed(1)} ${p.y.toFixed(1)}a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0`
        }
      }
      lineRef.current?.setAttribute('d', lines)
      dotRef.current?.setAttribute('d', dots)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" style={{ direction: 'ltr' }}>
      <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
        <path ref={lineRef} fill="none" stroke="rgba(101,221,230,0.55)" strokeWidth={1} strokeDasharray="3 3" />
        <path ref={dotRef} fill="#65DDE6" />
      </svg>
      {Object.values(items)}
    </div>
  )
}
