// Financial pathways and packets. One packet per dated cash line (stable id). Packets approach the Cash Core as
// their date nears (core = due on the selected day); receipts merge into the core, payments depart to their
// district after the due date. Conditional plan effects render as violet ghosts; at-risk payments pulse red.
import { ScreenLabel } from './ScreenLabel.tsx'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { DistrictId } from '../core/types.ts'
import { fmtMoney } from '../core/util.ts'
import type { PacketVM } from '../state/derived.ts'
import { ROUTES } from './layout.ts'

export const FLOW = { in: '#3ff2b5', out: '#ffa94d', actual: '#fff1c4', risk: '#ff4d5a', ghost: '#b49cff' }

function offsetPolyline(pts: [number, number][], off: number): THREE.Vector3[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)]
    const b = pts[Math.min(pts.length - 1, i + 1)]
    const dx = b[0] - a[0]
    const dz = b[1] - a[1]
    const l = Math.hypot(dx, dz) || 1
    return new THREE.Vector3(p[0] - (dz / l) * off, 0.75, p[1] + (dx / l) * off)
  })
}

export interface Lane {
  inCurve: THREE.CatmullRomCurve3
  outCurve: THREE.CatmullRomCurve3
}
let LANES: Partial<Record<DistrictId, Lane>> | null = null
export function lanes() {
  if (LANES) return LANES
  LANES = {}
  for (const [k, pts] of Object.entries(ROUTES) as [DistrictId, [number, number][]][]) {
    LANES[k] = { inCurve: new THREE.CatmullRomCurve3(offsetPolyline(pts, -1.25), false, 'centripetal', 0.2), outCurve: new THREE.CatmullRomCurve3(offsetPolyline(pts, 1.25), false, 'centripetal', 0.2) }
  }
  return LANES
}

function flowMaterial(color: string, dir: number) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) }, uDir: { value: dir }, uActive: { value: 1 }, uHot: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec2 vUv; uniform float uTime; uniform vec3 uColor; uniform float uDir; uniform float uActive; uniform float uHot;
      void main(){
        float x = vUv.x * 26.0 - uTime * 1.6 * uDir;
        float dash = smoothstep(0.55, 1.0, fract(x)) * 0.9;
        float edge = 1.0 - abs(vUv.y - 0.5) * 2.0;
        float a = (0.38 + dash * 0.95 + uHot * 0.35) * (0.4 + 0.6 * edge) * uActive;
        gl_FragColor = vec4(uColor * (2.2 + uHot + dash * 1.5), a);
      }`,
  })
}

const tmp = new THREE.Object3D()
const col = new THREE.Color()

export default function Flows({ packets, displayDay, lookahead, selectedId, onSelect, reduced, focus, hot, packetPos }: { packets: PacketVM[]; displayDay: React.MutableRefObject<number>; lookahead: number; selectedId: string | null; onSelect: (id: string) => void; reduced: boolean; focus: DistrictId | null; hot: Set<DistrictId>; packetPos: React.MutableRefObject<THREE.Vector3 | null> }) {
  const L = lanes()
  const tubes = useMemo(
    () =>
      (Object.entries(L) as [DistrictId, Lane][]).map(([k, l]) => ({
        k,
        inG: new THREE.TubeGeometry(l.inCurve, 160, 0.62, 8, false),
        outG: new THREE.TubeGeometry(l.outCurve, 160, 0.62, 8, false),
        inM: flowMaterial(FLOW.in, 1),
        outM: flowMaterial(FLOW.out, -1),
      })),
    [L],
  )
  const groups = useMemo(() => {
    const solid: PacketVM[] = []
    const soft: PacketVM[] = []
    const ghost: PacketVM[] = []
    for (const p of packets) {
      if (!L[p.line.district]) continue
      if (p.ghost) ghost.push(p)
      else if (p.line.state === 'actual' || p.line.state === 'committed') solid.push(p)
      else soft.push(p)
    }
    return { solid, soft, ghost }
  }, [packets, L])
  const refs = { solid: useRef<THREE.InstancedMesh>(null), soft: useRef<THREE.InstancedMesh>(null), ghost: useRef<THREE.InstancedMesh>(null) }
  const geo = useMemo(() => new THREE.CapsuleGeometry(0.62, 1.5, 4, 10).rotateZ(Math.PI / 2), [])
  const mats = useMemo(
    () => ({
      solid: new THREE.MeshBasicMaterial({ toneMapped: false }),
      soft: new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0.5 }),
      ghost: new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0.75, wireframe: true }),
    }),
    [],
  )
  const selRef = useRef<THREE.Group>(null)
  const sel = packets.find((p) => p.line.id === selectedId) ?? null
  const posOf = (p: PacketVM, dd: number, out: THREE.Vector3) => {
    const lane = L[p.line.district]!
    const isIn = p.line.amountMinor > 0
    const t = Math.max(0, Math.min(1, 1 - (p.line.day - dd) / lookahead))
    if (p.line.day >= dd || isIn) {
      ;(isIn ? lane.inCurve : lane.outCurve).getPointAt(Math.min(0.985, t * 0.985), out)
      return t >= 1 && isIn && p.line.day < dd - 0.5 ? 0 : 1
    }
    const f = Math.min(1, (dd - p.line.day) / 4)
    lane.outCurve.getPointAt(Math.max(0, 0.985 * (1 - f)), out)
    return f >= 1 ? 0 : 1
  }
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame((st) => {
    const time = st.clock.elapsedTime
    for (const t of tubes) {
      for (const m of [t.inM, t.outM]) {
        m.uniforms.uTime.value = reduced ? 0 : time
        m.uniforms.uActive.value = focus && focus !== t.k ? 0.35 : 1
        m.uniforms.uHot.value = hot.has(t.k) ? 0.6 + 0.4 * Math.sin(time * 4) : 0
      }
      t.outM.uniforms.uColor.value.set(hot.has(t.k) ? FLOW.risk : FLOW.out)
    }
    const dd = displayDay.current
    for (const key of ['solid', 'soft', 'ghost'] as const) {
      const m = refs[key].current
      if (!m) continue
      groups[key].forEach((p, i) => {
        const vis = posOf(p, dd, v)
        const s = vis ? 0.75 + Math.log10(Math.abs(p.line.amountMinor) / 100000 + 1) * 0.9 : 0.0001
        const bob = reduced ? 0 : Math.sin(time * 2 + i) * 0.12
        tmp.position.set(v.x, v.y + 0.9 + bob, v.z)
        tmp.scale.setScalar(s * (p.atRisk && !reduced ? 1 + 0.15 * Math.sin(time * 6) : 1))
        const lane = L[p.line.district]!
        const tt = Math.max(0, Math.min(0.98, 1 - (p.line.day - dd) / lookahead))
        const tan = (p.line.amountMinor > 0 ? lane.inCurve : lane.outCurve).getTangentAt(tt)
        tmp.rotation.set(0, Math.atan2(-tan.z, tan.x), 0)
        tmp.updateMatrix()
        m.setMatrixAt(i, tmp.matrix)
        col.set(p.ghost ? FLOW.ghost : p.atRisk ? FLOW.risk : p.line.state === 'actual' ? FLOW.actual : p.line.amountMinor > 0 ? FLOW.in : FLOW.out).multiplyScalar(p.ghost ? 1.4 : 2)
        m.setColorAt(i, col)
      })
      m.count = groups[key].length
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
    if (sel && selRef.current) {
      posOf(sel, dd, v)
      selRef.current.position.set(v.x, v.y, v.z)
      packetPos.current = selRef.current.position
      selRef.current.children[0].rotation.z = time
    } else packetPos.current = null
  })
  const click = (key: 'solid' | 'soft' | 'ghost') => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (e.instanceId === undefined) return
    const p = groups[key][e.instanceId]
    if (p) onSelect(p.line.id)
  }
  return (
    <group>
      {tubes.map((t) => (
        <group key={t.k}>
          <mesh geometry={t.inG} material={t.inM} renderOrder={2} />
          <mesh geometry={t.outG} material={t.outM} renderOrder={2} />
        </group>
      ))}
      {(['solid', 'soft', 'ghost'] as const).map((k) => (
        <instancedMesh key={k + groups[k].length} ref={refs[k]} args={[geo, mats[k], Math.max(1, groups[k].length)]} onClick={click(k)} frustumCulled={false} />
      ))}
      {sel && (
        <group ref={selRef}>
          <mesh position={[0, 0.3, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[2.2, 2.7, 6]} />
            <meshBasicMaterial color={new THREE.Color('#ffffff').multiplyScalar(2)} toneMapped={false} />
          </mesh>
          <mesh position={[0, 7, 0]}>
            <cylinderGeometry args={[0.08, 0.08, 12, 6]} />
            <meshBasicMaterial color={new THREE.Color('#65DDE6').multiplyScalar(2)} toneMapped={false} transparent opacity={0.7} />
          </mesh>
          <ScreenLabel position={[0, 14, 0]} zIndexRange={[30, 20]} interactive={false}>
            <div className="tw-packet-tag">
              <b>{fmtMoney(sel.line.amountMinor, { sign: true, compact: true })}</b>
              <span>
                {sel.line.date} · {sel.ghost ? 'conditional' : sel.line.state}
              </span>
            </div>
          </ScreenLabel>
        </group>
      )}
    </group>
  )
}
