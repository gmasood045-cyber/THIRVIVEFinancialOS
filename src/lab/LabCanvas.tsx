import ViewOffset from '../world/ViewOffset.tsx'
import { Line, OrbitControls } from '@react-three/drei'
import { ScreenLabel } from '../world/ScreenLabel.tsx'
import { Canvas, useFrame } from '@react-three/fiber'
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { balanceOn, cashNow } from '../core/cash.ts'
import { levelOf, type Level } from '../core/intel.ts'
import type { CashPath, DistrictId } from '../core/types.ts'
import { fmtMoney } from '../core/util.ts'
import { LEVEL_COLOR, planLines, usePaths, worldModel } from '../state/derived.ts'
import { useStore } from '../state/store.ts'
import { CELLS, COLS, ROWS } from '../world/layout.ts'

export interface WorldSpec {
  id: string
  label: string
  codes: string[]
  path: CashPath
  status: string
  conditional: boolean
}

/** Worlds shown side by side: same snapshot, same date, same camera. */
export function useWorlds(): WorldSpec[] {
  const { base, state, run } = usePaths()
  const mode = useStore((s) => s.ui.mode)
  const alt = useStore((s) => s.ui.labAlt)
  return useMemo(() => {
    const out: WorldSpec[] = [{ id: 'baseline', label: 'Baseline', codes: [], path: base, status: base.low >= state.policy.reserveMinor ? 'TARGET MET' : 'DISTRESSED', conditional: false }]
    if (!run) return out
    const p = run.alternatives.find((a) => a.id === 'primary')
    if (p) out.push({ id: 'primary', label: 'Primary plan', codes: p.codes, path: cashNow(state, mode, planLines(run, p.codes)), status: run.primary.label.split(' (')[0], conditional: true })
    const third = run.alternatives.find((a) => a.id === (alt ?? 'with_financing')) ?? run.alternatives.find((a) => a.id === 'next_best') ?? run.alternatives.find((a) => a.id === 'stress')
    if (third && third.id !== 'primary' && third.id !== 'baseline') out.push({ id: third.id, label: third.label.replace(' (conditional)', ''), codes: third.codes, path: third.kind === 'stress' ? { ...cashNow(state, mode, planLines(run, third.codes)), low: third.metrics.low } : cashNow(state, mode, planLines(run, third.codes)), status: third.targetMet ? 'TARGET MET' : 'TARGET UNMET', conditional: true })
    return out
  }, [base, state, run, mode, alt])
}

const SCALE = 0.105
function MiniCity({ levels }: { levels: Partial<Record<DistrictId, Level>> }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const items = useMemo(() => {
    const out: { x: number; z: number; h: number; w: number; d: DistrictId | null }[] = []
    let s = 7
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    for (const c of CELLS) {
      if (c.kind === 'core') continue
      const n = c.kind === 'houses' || c.kind === 'park' ? 4 : 6
      for (let i = 0; i < n; i++) {
        const tall = c.kind === 'towers' || c.kind === 'commercial' || c.kind === 'bank' || c.kind === 'hq'
        out.push({ x: (COLS[c.col] + ((i % 3) - 1) * 17 + (r() - 0.5) * 4) * SCALE, z: (ROWS[c.row] + (Math.floor(i / 3) - 0.5) * 16) * SCALE, h: (tall ? 3 + r() * 4 : c.kind === 'park' ? 0.4 : 0.8 + r() * 1.6) * (c.kind === 'houses' ? 0.5 : 1), w: c.kind === 'warehouses' || c.kind === 'logistics' ? 2.2 : 1.1, d: c.district })
      }
    }
    return out
  }, [])
  useFrame(() => {
    const m = ref.current
    if (!m) return
    const o = new THREE.Object3D()
    const col = new THREE.Color()
    items.forEach((it, i) => {
      o.position.set(it.x, it.h / 2 + 0.3, it.z)
      o.scale.set(it.w, it.h, 1.1)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
      const lv = it.d ? levels[it.d] : undefined
      col.set(lv ? LEVEL_COLOR[lv] : '#5f7896')
      if (!lv) col.multiplyScalar(0.8)
      m.setColorAt(i, col)
    })
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  })
  return (
    <instancedMesh ref={ref} args={[new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.3, emissive: new THREE.Color('#0a1a2a') }), items.length]} castShadow />
  )
}

function World({ spec, x, day, reserve, scale, state, run }: { spec: WorldSpec; x: number; day: number; reserve: number; scale: number; state: ReturnType<typeof usePaths>['state']; run: ReturnType<typeof usePaths>['run'] }) {
  const wm = useMemo(() => worldModel(state, spec.path, day, run, false), [state, spec.path, day, run])
  const levels = useMemo(() => Object.fromEntries(wm.districts.map((d) => [d.id, d.level])) as Partial<Record<DistrictId, Level>>, [wm])
  const R = 21
  const yOf = (m: number) => 1.2 + Math.max(-2.5, (m / scale) * 9)
  const river = useMemo(() => {
    const pts: [number, number, number][] = []
    const cols: [number, number, number][] = []
    spec.path.days.forEach((d, i) => {
      const a = (i / spec.path.days.length) * Math.PI * 1.8 - Math.PI * 0.9 + Math.PI / 2
      pts.push([Math.cos(a) * R, yOf(d.closing), Math.sin(a) * R])
      const c = new THREE.Color(LEVEL_COLOR[levelOf(d.closing, reserve)])
      cols.push([c.r * 1.6, c.g * 1.6, c.b * 1.6])
    })
    return { pts, cols }
  }, [spec.path, reserve, scale]) // eslint-disable-line react-hooks/exhaustive-deps
  const cur = day <= 0 ? spec.path.opening : balanceOn(spec.path, day)
  const lvl = levelOf(cur, reserve)
  const markerIdx = Math.max(0, Math.min(river.pts.length - 1, day - 1))
  const colH = Math.max(0.2, (Math.max(0, cur) / scale) * 14)
  return (
    <group position={[x, 0, 0]}>
      <mesh position={[0, -0.6, 0]} receiveShadow>
        <cylinderGeometry args={[24, 25.5, 1.6, 64]} />
        <meshStandardMaterial color="#0e2238" metalness={0.6} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0.25, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[23.6, 24.2, 96]} />
        <meshBasicMaterial color={new THREE.Color(LEVEL_COLOR[levelOf(spec.path.low, reserve)]).multiplyScalar(2)} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.2, 0]} receiveShadow>
        <boxGeometry args={[34, 0.3, 24]} />
        <meshStandardMaterial color="#1a3350" roughness={0.8} />
      </mesh>
      <MiniCity levels={levels} />
      <mesh position={[0, 0.4 + colH / 2, 0]}>
        <cylinderGeometry args={[0.9, 0.9, colH, 20]} />
        <meshBasicMaterial color={new THREE.Color(LEVEL_COLOR[lvl]).multiplyScalar(2.2)} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.4 + (reserve / scale) * 14, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.8, 0.12, 8, 32]} />
        <meshBasicMaterial color={new THREE.Color('#E8B75A').multiplyScalar(2)} toneMapped={false} />
      </mesh>
      <Line points={river.pts} vertexColors={river.cols} lineWidth={3.2} />
      <mesh position={[Math.cos(0) * 0, yOf(reserve), 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[R, 0.06, 6, 128]} />
        <meshBasicMaterial color="#E8B75A" transparent opacity={0.6} />
      </mesh>
      {river.pts[markerIdx] && (
        <mesh position={river.pts[markerIdx]}>
          <sphereGeometry args={[0.7, 16, 12]} />
          <meshBasicMaterial color={new THREE.Color('#ffffff').multiplyScalar(2)} toneMapped={false} />
        </mesh>
      )}
      <ScreenLabel position={[0, 17, 0]} zIndexRange={[20, 0]}>
        <div className="tw-card" style={{ minWidth: 200, flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
          <span className="tw-card-name">
            {spec.label}
            {spec.conditional ? ' · conditional' : ''}
          </span>
          <span className="tw-card-val" style={{ color: LEVEL_COLOR[levelOf(spec.path.low, reserve)] }}>
            low {fmtMoney(spec.path.low, { compact: true })}
          </span>
          <span className="tw-card-sub">
            {spec.codes.join('+') || 'no action'} · {spec.status} · today {fmtMoney(cur, { compact: true })}
          </span>
        </div>
      </ScreenLabel>
    </group>
  )
}

export default function LabCanvas() {
  const worlds = useWorlds()
  const { state, run, base } = usePaths()
  const day = useStore((s) => s.ui.day)
  const reduced = useStore((s) => s.ui.reducedMotion)
  const scale = useMemo(() => Math.max(state.business.openingMinor, ...base.days.map((d) => d.closing)) * 1.1, [state, base])
  const spacing = 58
  return (
    <Canvas shadows="percentage" dpr={[1, 1.5]} flat camera={{ position: [0, 92, 178], fov: 34 }} gl={{ preserveDrawingBuffer: true }} aria-label="Decision Lab: parallel financial worlds">
      <ViewOffset fit={1.15} />
      <color attach="background" args={['#050d1a']} />
      <fog attach="fog" args={['#050d1a', 160, 360]} />
      <hemisphereLight args={['#7fa8ff', '#0a0f1a', 0.6]} />
      <directionalLight position={[60, 120, 80]} intensity={1.6} color="#cfe0ff" castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-120} shadow-camera-right={120} shadow-camera-top={60} shadow-camera-bottom={-60} />
      <pointLight position={[0, 30, 0]} intensity={600} color="#65DDE6" distance={160} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.4, 0]} receiveShadow>
        <planeGeometry args={[600, 400]} />
        <meshStandardMaterial color="#07121f" metalness={0.75} roughness={0.32} />
      </mesh>
      <gridHelper args={[600, 120, '#1d4b6e', '#0d2236']} position={[0, -1.35, 0]} />
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 150, 30, -60]}>
          <boxGeometry args={[2, 60, 2]} />
          <meshBasicMaterial color={new THREE.Color('#65DDE6').multiplyScalar(1.6)} toneMapped={false} />
        </mesh>
      ))}
      <mesh position={[0, 56, -80]}>
        <boxGeometry args={[300, 1, 1]} />
        <meshBasicMaterial color={new THREE.Color('#3d7bff').multiplyScalar(1.8)} toneMapped={false} />
      </mesh>
      {worlds.map((w, i) => (
        <World key={w.id} spec={w} x={(i - (worlds.length - 1) / 2) * spacing} day={day} reserve={state.policy.reserveMinor} scale={scale} state={state} run={run} />
      ))}
      <OrbitControls makeDefault target={[0, 6, 0]} maxPolarAngle={1.38} minDistance={40} maxDistance={320} enableDamping={!reduced} />
      <EffectComposer>
        <Bloom mipmapBlur intensity={0.9} luminanceThreshold={0.9} />
        <Vignette offset={0.25} darkness={0.6} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    </Canvas>
  )
}
