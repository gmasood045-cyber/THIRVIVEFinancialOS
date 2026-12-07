import ViewOffset from '../world/ViewOffset.tsx'
import { OrbitControls, RoundedBox } from '@react-three/drei'
import { ScreenLabel } from '../world/ScreenLabel.tsx'
import { Canvas, useFrame } from '@react-three/fiber'
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { useEffect, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router'
import * as THREE from 'three'
import { SPECIALISTS, type AgentId } from '../core/agents.ts'
import { balanceOn } from '../core/cash.ts'
import { levelOf } from '../core/intel.ts'
import { fmtMoney } from '../core/util.ts'
import { LEVEL_COLOR, usePaths } from '../state/derived.ts'
import { useStore, type AgentState } from '../state/store.ts'
import Sky from '../world/Sky.tsx'
import { CELLS, COLS, ROWS } from '../world/layout.ts'

const DESKS: Record<AgentId, [number, number, number]> = { cfo: [-22, 0, 4], guardian: [-8, 0, 4], recovery: [6, 0, 4], detective: [-22, 0, 18], architect: [-8, 0, 18], operations: [6, 0, 18] }
const BOARD: Record<AgentId, [number, number, number]> = Object.fromEntries(SPECIALISTS.map((s, i) => [s.id, [30 + Math.cos((i / 6) * Math.PI * 2) * 9, 0, 6 + Math.sin((i / 6) * Math.PI * 2) * 9]])) as Record<AgentId, [number, number, number]>
const STATE_C: Record<AgentState, string> = { idle: '#5d708d', queued: '#E8B75A', running: '#65DDE6', completed: '#35CDA2', error: '#EF6969' }
const SKIN = ['#c99a78', '#8d5a3e', '#e2b896', '#a8714f', '#d9a982', '#6e4430']
const HAIR = ['#1d1612', '#2c1c10', '#4a3424', '#0f0d0c', '#5a4030', '#1a1a1a']

function drawScreen(c: HTMLCanvasElement, name: string, color: string, state: AgentState, task: string) {
  const g = c.getContext('2d')!
  g.fillStyle = '#06111f'
  g.fillRect(0, 0, 256, 160)
  g.fillStyle = color
  g.fillRect(0, 0, 256, 6)
  g.fillStyle = '#eaf5ff'
  g.font = 'bold 20px Inter, sans-serif'
  g.fillText(name, 12, 34)
  g.fillStyle = STATE_C[state]
  g.font = 'bold 15px Inter, sans-serif'
  g.fillText(state.toUpperCase(), 12, 58)
  g.fillStyle = '#9fb3cc'
  g.font = '13px Inter, sans-serif'
  const words = task.split(' ')
  let line = ''
  let y = 82
  for (const w of words) {
    if ((line + w).length > 30) {
      g.fillText(line, 12, y)
      y += 17
      line = ''
      if (y > 150) break
    }
    line += w + ' '
  }
  if (y <= 150) g.fillText(line, 12, y)
}

function Workstation({ id, pos }: { id: AgentId; pos: [number, number, number] }) {
  const sp = SPECIALISTS.find((s) => s.id === id)!
  const st = useStore((s) => s.agents[id])
  const { canvas, tex } = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 256
    c.height = 160
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return { canvas: c, tex: t }
  }, [])
  useEffect(() => {
    drawScreen(canvas, sp.name, sp.color, st.state, st.task)
    tex.needsUpdate = true
  }, [canvas, tex, sp, st])
  return (
    <group position={pos}>
      <RoundedBox args={[9, 0.35, 4.2]} radius={0.12} position={[0, 2.6, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#d9dee6" roughness={0.35} metalness={0.1} />
      </RoundedBox>
      {[-4, 4].map((x) => (
        <mesh key={x} position={[x, 1.3, 0]} castShadow>
          <boxGeometry args={[0.25, 2.6, 3.6]} />
          <meshStandardMaterial color="#9aa3ad" metalness={0.6} roughness={0.3} />
        </mesh>
      ))}
      <group position={[0, 4.6, -1.4]} rotation={[-0.08, 0, 0]}>
        <mesh castShadow>
          <boxGeometry args={[5.2, 3.3, 0.18]} />
          <meshStandardMaterial color="#10161f" metalness={0.5} roughness={0.3} />
        </mesh>
        <mesh position={[0, 0, 0.1]}>
          <planeGeometry args={[4.9, 3.05]} />
          <meshBasicMaterial map={tex} toneMapped={false} />
        </mesh>
      </group>
      <mesh position={[0, 3.1, -1.4]}>
        <cylinderGeometry args={[0.12, 0.2, 1.1, 8]} />
        <meshStandardMaterial color="#333a44" />
      </mesh>
      <mesh position={[0, 1.6, 3]} castShadow>
        <boxGeometry args={[2.4, 0.3, 2.2]} />
        <meshStandardMaterial color="#1f2a38" roughness={0.6} />
      </mesh>
      <mesh position={[0, 3, 4.1]} castShadow>
        <boxGeometry args={[2.4, 2.8, 0.3]} />
        <meshStandardMaterial color="#1f2a38" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.06, 1]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[3.2, 3.5, 48]} />
        <meshBasicMaterial color={new THREE.Color(sp.color).multiplyScalar(1.6)} toneMapped={false} transparent opacity={0.5} />
      </mesh>
    </group>
  )
}

/** Procedural specialist. Pose and motion are a function of the agent's real task state. */
function Person({ id, idx, board }: { id: AgentId; idx: number; board: boolean }) {
  const sp = SPECIALISTS.find((s) => s.id === id)!
  const st = useStore((s) => s.agents[id])
  const reduced = useStore((s) => s.ui.reducedMotion)
  const nav = useNavigate()
  const root = useRef<THREE.Group>(null)
  const armL = useRef<THREE.Group>(null)
  const armR = useRef<THREE.Group>(null)
  const legL = useRef<THREE.Group>(null)
  const legR = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  const ring = useRef<THREE.MeshBasicMaterial>(null)
  const target = useMemo(() => new THREE.Vector3(), [])
  useFrame((s, dt) => {
    const g = root.current
    if (!g) return
    const desk = DESKS[id]
    const spot = board ? BOARD[id] : [desk[0], 0, desk[2] + 3]
    target.set(spot[0], 0, spot[2])
    const d = target.clone().sub(g.position)
    const dist = d.length()
    const moving = dist > 0.2
    if (moving) {
      const step = Math.min(dist, (reduced ? 999 : 9) * dt)
      g.position.addScaledVector(d.normalize(), step)
      g.rotation.y = Math.atan2(d.x, d.z)
    } else g.rotation.y = board ? Math.atan2(30 - g.position.x, 6 - g.position.z) : Math.PI
    const t = s.clock.elapsedTime + idx
    const k = reduced ? 0 : 1
    const walk = moving ? Math.sin(t * 9) * 0.6 * k : 0
    if (legL.current && legR.current) {
      legL.current.rotation.x = walk
      legR.current.rotation.x = -walk
    }
    const typing = st.state === 'running' && !moving
    const thinking = st.state === 'queued' && !moving
    const presenting = board && st.state === 'running' && !moving
    if (armL.current && armR.current) {
      armL.current.rotation.x = moving ? -walk : presenting ? -1.9 + Math.sin(t * 2) * 0.2 * k : typing ? -1.1 + Math.sin(t * 14) * 0.12 * k : thinking ? -0.3 : 0.05
      armR.current.rotation.x = moving ? walk : presenting ? -0.4 : typing ? -1.1 + Math.cos(t * 14) * 0.12 * k : thinking ? -2.2 : 0.05
      armR.current.rotation.z = thinking ? 0.5 : 0
    }
    if (head.current) head.current.rotation.y = st.state === 'idle' ? Math.sin(t * 0.6) * 0.35 * k : 0
    if (head.current) head.current.rotation.x = st.state === 'error' ? Math.sin(t * 6) * 0.25 * k : thinking ? 0.2 : 0
    g.children[0].scale.y = 1 + Math.sin(t * 1.6) * 0.012 * k
    if (ring.current) ring.current.color.set(STATE_C[st.state]).multiplyScalar(st.state === 'running' ? 2 + Math.sin(t * 5) * 0.6 * k : 1.4)
  })
  const desk = DESKS[id]
  const skin = SKIN[idx % SKIN.length]
  const suit = new THREE.Color(sp.color).lerp(new THREE.Color('#1b2433'), 0.55).getStyle()
  return (
    <group ref={root} position={[desk[0], 0, desk[2] + 3]}>
      <group>
        <mesh position={[0, 4.4, 0]} castShadow>
          <capsuleGeometry args={[0.85, 1.9, 6, 12]} />
          <meshStandardMaterial color={suit} roughness={0.6} />
        </mesh>
        <mesh position={[0, 5.3, 0.62]}>
          <boxGeometry args={[0.5, 1.1, 0.12]} />
          <meshStandardMaterial color={sp.color} emissive={sp.color} emissiveIntensity={0.3} />
        </mesh>
      </group>
      <group ref={head} position={[0, 6.6, 0]}>
        <mesh castShadow>
          <sphereGeometry args={[0.72, 20, 16]} />
          <meshStandardMaterial color={skin} roughness={0.7} />
        </mesh>
        <mesh position={[0, 0.28, -0.08]} scale={[1.04, 0.72, 1.08]}>
          <sphereGeometry args={[0.74, 20, 12, 0, Math.PI * 2, 0, Math.PI / 1.7]} />
          <meshStandardMaterial color={HAIR[idx % HAIR.length]} roughness={0.8} />
        </mesh>
      </group>
      {([[-1.12, armL], [1.12, armR]] as const).map(([x, r]) => (
        <group key={x} ref={r} position={[x, 5.5, 0]}>
          <mesh position={[0, -1.1, 0]} castShadow>
            <capsuleGeometry args={[0.28, 1.7, 4, 8]} />
            <meshStandardMaterial color={suit} roughness={0.6} />
          </mesh>
          <mesh position={[0, -2.25, 0]}>
            <sphereGeometry args={[0.26, 10, 8]} />
            <meshStandardMaterial color={skin} />
          </mesh>
        </group>
      ))}
      {([[-0.45, legL], [0.45, legR]] as const).map(([x, r]) => (
        <group key={x} ref={r} position={[x, 3, 0]}>
          <mesh position={[0, -1.45, 0]} castShadow>
            <capsuleGeometry args={[0.34, 2.2, 4, 8]} />
            <meshStandardMaterial color="#1a2130" roughness={0.7} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.3, 1.6, 32]} />
        <meshBasicMaterial ref={ring} toneMapped={false} transparent opacity={0.85} />
      </mesh>
      <ScreenLabel position={[0, 8.4, 0]} zIndexRange={[20, 0]}>
        <button onClick={() => nav(`/hq/agent/${id}`)} className="tw-card is-compact" style={{ borderColor: STATE_C[st.state] }} aria-label={`${sp.name}: ${st.state}`}>
          <span className="tw-card-body">
            <span className="tw-card-name">{sp.name}</span>
            <span className="tw-card-sub" style={{ color: STATE_C[st.state] }}>
              {st.state}
            </span>
          </span>
        </button>
      </ScreenLabel>
    </group>
  )
}

function VideoWall() {
  const { base, state } = usePaths()
  const tex = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 1024
    c.height = 400
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [])
  useEffect(() => {
    const c = tex.image as HTMLCanvasElement
    const g = c.getContext('2d')!
    g.fillStyle = '#04101e'
    g.fillRect(0, 0, 1024, 400)
    g.fillStyle = '#65DDE6'
    g.font = 'bold 30px Inter, sans-serif'
    g.fillText(`${state.business.name} · 13-week Safety Path`, 30, 48)
    const vs = base.days.map((d) => d.closing)
    const mn = Math.min(0, ...vs, state.policy.reserveMinor)
    const mx = Math.max(...vs, base.opening)
    const y = (v: number) => 360 - ((v - mn) / (mx - mn || 1)) * 270
    g.strokeStyle = '#E8B75A'
    g.setLineDash([10, 8])
    g.beginPath()
    g.moveTo(30, y(state.policy.reserveMinor))
    g.lineTo(994, y(state.policy.reserveMinor))
    g.stroke()
    g.setLineDash([])
    g.strokeStyle = '#65DDE6'
    g.lineWidth = 4
    g.beginPath()
    vs.forEach((v, i) => (i ? g.lineTo(30 + (i / (vs.length - 1)) * 964, y(v)) : g.moveTo(30, y(v))))
    g.stroke()
    g.fillStyle = '#EF6969'
    g.font = 'bold 24px Inter, sans-serif'
    g.fillText(`Low ${fmtMoney(base.low)} · D${base.lowDay}`, 30, 390)
    g.fillStyle = '#9fb3cc'
    g.fillText(`Reserve ${fmtMoney(state.policy.reserveMinor)}`, 560, 390)
    tex.needsUpdate = true
  }, [tex, base, state])
  return (
    <group position={[-48, 14, 12]} rotation={[0, Math.PI / 2, 0]}>
      <mesh>
        <boxGeometry args={[40, 16.5, 0.6]} />
        <meshStandardMaterial color="#0a0f16" metalness={0.5} />
      </mesh>
      <mesh position={[0, 0, 0.35]}>
        <planeGeometry args={[38.5, 15]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
    </group>
  )
}

function Hologram() {
  const { base, state } = usePaths()
  const day = useStore((s) => s.ui.day)
  const reduced = useStore((s) => s.ui.reducedMotion)
  const grp = useRef<THREE.Group>(null)
  const cash = day <= 0 ? base.opening : balanceOn(base, day)
  const col = LEVEL_COLOR[levelOf(cash, state.policy.reserveMinor)]
  const holo = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color('#65DDE6').multiplyScalar(1.4), transparent: true, opacity: 0.38, toneMapped: false, wireframe: false, depthWrite: false, blending: THREE.AdditiveBlending }), [])
  const boxes = useMemo(() => {
    const out: [number, number, number, number][] = []
    let s = 3
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    for (const c of CELLS) {
      if (c.kind === 'core' || c.kind === 'park') continue
      for (let i = 0; i < 3; i++) out.push([(COLS[c.col] + (i - 1) * 16) * 0.028, (ROWS[c.row] + (r() - 0.5) * 14) * 0.028, c.kind === 'towers' || c.kind === 'commercial' || c.kind === 'bank' ? 0.6 + r() * 0.9 : 0.15 + r() * 0.35, 0.3])
    }
    return out
  }, [])
  useFrame((_, dt) => {
    if (grp.current && !reduced) grp.current.rotation.y += dt * 0.12
  })
  const h = Math.max(0.1, (Math.max(0, cash) / Math.max(1, base.opening)) * 2.6)
  return (
    <group position={[30, 3.2, 6]}>
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={[6, 6.3, 3.2, 64]} />
        <meshStandardMaterial color="#101824" metalness={0.7} roughness={0.25} />
      </mesh>
      <mesh position={[0, 1.62, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[5.4, 5.9, 96]} />
        <meshBasicMaterial color={new THREE.Color('#ffffff').multiplyScalar(2)} toneMapped={false} />
      </mesh>
      <group ref={grp} position={[0, 2.2, 0]}>
        {boxes.map(([x, z, hh, w], i) => (
          <mesh key={i} position={[x, hh / 2, z]} material={holo}>
            <boxGeometry args={[w, hh, w]} />
          </mesh>
        ))}
        <mesh position={[0, h / 2, 0]}>
          <cylinderGeometry args={[0.22, 0.22, h, 16]} />
          <meshBasicMaterial color={new THREE.Color(col).multiplyScalar(2.4)} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[4.4, 4.6, 96]} />
          <meshBasicMaterial color={new THREE.Color('#65DDE6').multiplyScalar(2)} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
      </group>
      <mesh position={[0, 4.2, 0]}>
        <cylinderGeometry args={[4.6, 5.6, 4, 48, 1, true]} />
        <meshBasicMaterial color="#65DDE6" transparent opacity={0.06} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <ScreenLabel position={[0, 8.6, 0]} zIndexRange={[20, 0]}>
        <div className="tw-packet-tag">
          <b>Cash Core hologram · {fmtMoney(cash, { compact: true })}</b>
          <span>Same canonical snapshot as Cash World</span>
        </div>
      </ScreenLabel>
    </group>
  )
}

function Room() {
  const glass = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#a9d8ff', transparent: true, opacity: 0.12, roughness: 0.05, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false }), [])
  const skyline = useMemo(() => {
    const out: [number, number, number, number][] = []
    let s = 11
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 70; i++) out.push([-80 + i * 2.6 + r(), -70 - r() * 60, 8 + r() * 46, 2 + r() * 3])
    return out
  }, [])
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[110, 60]} />
        <meshStandardMaterial color="#3b2f28" roughness={0.42} metalness={0.15} />
      </mesh>
      {Array.from({ length: 22 }, (_, i) => (
        <mesh key={i} position={[-54 + i * 5, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.06, 60]} />
          <meshBasicMaterial color="#2a211c" />
        </mesh>
      ))}
      <mesh position={[0, 26, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[110, 60]} />
        <meshStandardMaterial color="#d7dde4" roughness={0.9} />
      </mesh>
      {[-20, -6, 8, 22].map((z) => (
        <mesh key={z} position={[0, 25.8, z]}>
          <boxGeometry args={[100, 0.3, 0.8]} />
          <meshBasicMaterial color={new THREE.Color('#fff4e0').multiplyScalar(2.2)} toneMapped={false} />
        </mesh>
      ))}
      <mesh position={[0, 13, -30]}>
        <planeGeometry args={[110, 26]} />
        <primitive object={glass} attach="material" />
      </mesh>
      {Array.from({ length: 12 }, (_, i) => (
        <mesh key={i} position={[-52 + i * 9.5, 13, -29.8]}>
          <boxGeometry args={[0.4, 26, 0.4]} />
          <meshStandardMaterial color="#2a3442" metalness={0.8} roughness={0.3} />
        </mesh>
      ))}
      <mesh position={[-55, 13, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[60, 26]} />
        <meshStandardMaterial color="#1a2433" roughness={0.8} />
      </mesh>
      {skyline.map(([x, z, h, w], i) => (
        <mesh key={i} position={[x, h / 2 - 6, z]}>
          <boxGeometry args={[w * 3, h, w * 3]} />
          <meshStandardMaterial color="#1c2a44" emissive={i % 3 ? '#ffb86b' : '#7fd4ff'} emissiveIntensity={0.16 + (i % 5) * 0.05} />
        </mesh>
      ))}
      <group position={[30, 0, 6]}>
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
          const a = (i / 8) * Math.PI * 2
          return (
            <mesh key={i} position={[Math.cos(a) * 13, 12, Math.sin(a) * 13]} rotation={[0, -a + Math.PI / 2, 0]}>
              <planeGeometry args={[10.4, 24]} />
              <primitive object={glass} attach="material" />
            </mesh>
          )
        })}
        <mesh position={[0, 24, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[13, 0.25, 8, 96]} />
          <meshBasicMaterial color={new THREE.Color('#65DDE6').multiplyScalar(2)} toneMapped={false} />
        </mesh>
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
          const a = (i / 8) * Math.PI * 2 + 0.2
          return (
            <mesh key={i} position={[Math.cos(a) * 9.6, 1.8, Math.sin(a) * 9.6]} castShadow>
              <boxGeometry args={[2, 3.6, 2]} />
              <meshStandardMaterial color="#e8ebef" roughness={0.5} />
            </mesh>
          )
        })}
      </group>
    </group>
  )
}

export default function HQCanvas() {
  const board = useStore((s) => s.board.running || s.board.steps.length > 0)
  const reduced = useStore((s) => s.ui.reducedMotion)
  return (
    <Canvas shadows="percentage" dpr={[1, 1.5]} flat camera={{ position: [6, 34, 66], fov: 40 }} gl={{ preserveDrawingBuffer: true }} aria-label="AI Headquarters 3D office">
      <ViewOffset fit={1.15} />
      <color attach="background" args={['#0b1631']} />
      <Sky />
      <hemisphereLight args={['#cfe0ff', '#3a2a22', 0.9]} />
      <directionalLight position={[20, 40, 30]} intensity={1.6} color="#fff1dc" castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-60} shadow-camera-right={60} shadow-camera-top={40} shadow-camera-bottom={-40} />
      <pointLight position={[30, 14, 6]} intensity={300} color="#65DDE6" distance={40} />
      <pointLight position={[-10, 20, 10]} intensity={400} color="#ffe2b8" distance={70} />
      <Room />
      <VideoWall />
      <Hologram />
      {SPECIALISTS.map((s) => (
        <Workstation key={s.id} id={s.id} pos={DESKS[s.id]} />
      ))}
      {SPECIALISTS.map((s, i) => (
        <Person key={s.id} id={s.id} idx={i} board={board} />
      ))}
      <OrbitControls makeDefault target={[4, 6, 8]} maxPolarAngle={1.45} minDistance={20} maxDistance={110} enableDamping={!reduced} />
      <EffectComposer>
        <Bloom mipmapBlur intensity={0.7} luminanceThreshold={0.92} />
        <Vignette offset={0.25} darkness={0.5} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    </Canvas>
  )
}
