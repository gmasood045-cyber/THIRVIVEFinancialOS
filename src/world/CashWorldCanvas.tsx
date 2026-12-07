import ViewOffset from './ViewOffset.tsx'
import { CameraControls, Environment, Lightformer } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { DistrictId } from '../core/types.ts'
import { worldModel } from '../state/derived.ts'
import { useStore, type Quality } from '../state/store.ts'
import { usePaths } from '../state/derived.ts'
import { camera, HOME, MOBILE_HOME } from './camera.ts'
import CashCore from './CashCore.tsx'
import City from './City.tsx'
import Flows from './Flows.tsx'
import { FOCUS } from './layout.ts'
import Labels from './Labels.tsx'
import Sky from './Sky.tsx'

export interface QualityCfg {
  shadows: boolean
  post: boolean
  dpr: [number, number]
  msaa: number
  shadowSize: number
}
export function qualityCfg(q: Quality, soft: boolean, mobile: boolean): QualityCfg {
  const eff = q === 'auto' ? (soft || mobile ? 'balanced' : 'high') : q
  if (eff === 'high') return { shadows: true, post: true, dpr: [1, 2], msaa: 4, shadowSize: 2048 }
  if (eff === 'balanced') return { shadows: true, post: true, dpr: [1, 1.25], msaa: 0, shadowSize: 1024 }
  return { shadows: false, post: false, dpr: [1, 1], msaa: 0, shadowSize: 512 }
}

function Rig({ focus, follow, reduced, mobile, packetPos }: { focus: DistrictId | null; follow: boolean; reduced: boolean; mobile: boolean; packetPos: React.MutableRefObject<THREE.Vector3 | null> }) {
  const ref = useRef<CameraControls>(null)
  useEffect(() => {
    camera.controls = ref.current as unknown as typeof camera.controls
    const h = mobile ? MOBILE_HOME : HOME
    ref.current?.setLookAt(...h.pos, ...h.target, false)
  }, [mobile])
  useEffect(() => {
    const c = ref.current
    if (!c) return
    if (!focus) return
    const f = FOCUS[focus]
    c.setLookAt(...f.pos, ...f.target, !reduced)
  }, [focus, reduced])
  useFrame(() => {
    if (follow && packetPos.current && ref.current) {
      const p = packetPos.current
      ref.current.moveTo(p.x, p.y + 4, p.z, !reduced)
    }
  })
  return <CameraControls ref={ref} makeDefault minDistance={30} maxDistance={620} maxPolarAngle={1.32} smoothTime={reduced ? 0 : 0.6} dollySpeed={0.6} />
}

function DayDriver({ day, reduced, out }: { day: number; reduced: boolean; out: React.MutableRefObject<number> }) {
  useFrame((_, dt) => {
    out.current = reduced ? day : out.current + (day - out.current) * Math.min(1, dt * 3.5)
  })
  return null
}

function Detect({ onSoft }: { onSoft: (s: boolean) => void }) {
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    const c = gl.getContext()
    const ext = c.getExtension('WEBGL_debug_renderer_info')
    const r = String(ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER))
    onSoft(/swiftshader|llvmpipe|software/i.test(r))
    ;(window as unknown as { __thrRenderer?: string }).__thrRenderer = r
  }, [gl, onSoft])
  return null
}

export default function CashWorldCanvas({ hideLabels = false }: { hideLabels?: boolean }) {
  const { base, plan, state, run } = usePaths()
  const ui = useStore((s) => s.ui)
  const select = useStore((s) => s.select)
  const [soft, setSoft] = useState(false)
  const [hover, setHover] = useState<DistrictId | null>(null)
  const mobile = typeof window !== 'undefined' && window.innerWidth < 760
  const q = qualityCfg(ui.quality, soft, mobile)
  const withPlan = ui.overlay === 'plan' && !!plan
  const wm = useMemo(() => worldModel(state, base, ui.day, run, withPlan), [state, base, ui.day, run, withPlan])
  const displayDay = useRef(ui.day)
  const packetPos = useRef<THREE.Vector3 | null>(null)
  const scale = useMemo(() => Math.max(state.business.openingMinor, ...base.days.map((d) => d.closing)) * 1.08, [state, base])
  const focus = ui.selected?.kind === 'district' ? ui.selected.id : ui.selected?.kind === 'core' ? 'core' : null
  const hot = useMemo(() => new Set(wm.districts.filter((d) => d.atRisk > 0).map((d) => d.id)), [wm])
  const selLine = ui.selected?.kind === 'line' ? ui.selected.id : null
  return (
    <Canvas
      shadows={q.shadows ? "percentage" : false}
      dpr={q.dpr}
      flat={q.post}
      camera={{ fov: 30, near: 1, far: 4000, position: HOME.pos }}
      gl={{ antialias: !q.post, powerPreference: 'high-performance', preserveDrawingBuffer: true }}
      onPointerMissed={() => setHover(null)}
      aria-label="Cash World 3D scene"
    >
      <Detect onSoft={setSoft} />
      <ViewOffset />
      <color attach="background" args={['#0b1631']} />
      <fog attach="fog" args={['#1d2448', 640, 1800]} />
      <Sky />
      <hemisphereLight args={['#a8c0ff', '#4a3428', 0.62]} />
      <ambientLight intensity={0.12} />
      <directionalLight
        castShadow={q.shadows}
        position={[240, 170, -150]}
        intensity={2.6}
        color="#ffc08a"
        shadow-mapSize={[q.shadowSize, q.shadowSize]}
        shadow-camera-left={-200}
        shadow-camera-right={200}
        shadow-camera-top={170}
        shadow-camera-bottom={-170}
        shadow-camera-near={10}
        shadow-camera-far={700}
        shadow-bias={-0.0004}
        shadow-normalBias={0.6}
      />
      <directionalLight position={[-220, 160, 240]} intensity={0.7} color="#8fb0ff" />
      <Suspense fallback={null}>
        <Environment resolution={128} frames={1}>
          <Lightformer form="rect" intensity={3} color="#ffb27a" position={[60, 8, -40]} scale={[60, 14, 1]} />
          <Lightformer form="rect" intensity={1.4} color="#7aa7ff" position={[0, 40, 0]} rotation-x={Math.PI / 2} scale={[80, 80, 1]} />
          <Lightformer form="rect" intensity={0.8} color="#c58bd6" position={[-60, 10, 30]} scale={[60, 10, 1]} />
          <Lightformer form="ring" intensity={2} color="#65DDE6" position={[0, 6, 50]} scale={10} />
        </Environment>
      </Suspense>
      <City shadows={q.shadows} onDistrict={(d) => select({ kind: 'district', id: d })} hovered={hover ?? focus} onHover={setHover} />
      <CashCore cash={wm.core.cash} reserve={wm.core.reserve} scale={scale} level={wm.core.level} reduced={ui.reducedMotion} onSelect={() => select({ kind: 'core' })} selected={ui.selected?.kind === 'core'} />
      <Flows packets={wm.packets} displayDay={displayDay} lookahead={91} selectedId={selLine} onSelect={(id) => select({ kind: 'line', id })} reduced={ui.reducedMotion} focus={focus && focus !== 'core' ? focus : null} hot={hot} packetPos={packetPos} />
      <Labels districts={wm.districts} lang={ui.lang} onSelect={(d) => select({ kind: 'district', id: d })} selected={focus} compact={mobile} hide={hideLabels} />
      <DayDriver day={ui.day} reduced={ui.reducedMotion} out={displayDay} />
      <Rig focus={focus} follow={ui.follow} reduced={ui.reducedMotion} mobile={mobile} packetPos={packetPos} />
      {q.post && (
        <EffectComposer multisampling={q.msaa}>
          <Bloom mipmapBlur intensity={0.9} luminanceThreshold={0.95} luminanceSmoothing={0.25} />
          <Vignette eskil={false} offset={0.22} darkness={0.55} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </Canvas>
  )
}
