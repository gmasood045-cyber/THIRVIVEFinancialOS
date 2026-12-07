import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { Level } from '../core/intel.ts'
import type { Minor } from '../core/types.ts'
import { materials } from './materials.ts'

const LEVEL: Record<Level, string> = { healthy: '#35CDA2', watch: '#E8B75A', pressure: '#F08B46', critical: '#EF6969' }
const H = 78

/** Central Treasury · Cash Core: the inner light column is the closing cash on the selected day; the amber ring is the reserve. */
export default function CashCore({ cash, reserve, scale, level, reduced, onSelect, selected }: { cash: Minor; reserve: Minor; scale: Minor; level: Level; reduced: boolean; onSelect: () => void; selected: boolean }) {
  const mats = materials()
  const shaft = useMemo(() => {
    const s = new THREE.Shape()
    const r = 2.6
    const w = 7
    s.moveTo(-w + r, -w)
    s.lineTo(w - r, -w)
    s.quadraticCurveTo(w, -w, w, -w + r)
    s.lineTo(w, w - r)
    s.quadraticCurveTo(w, w, w - r, w)
    s.lineTo(-w + r, w)
    s.quadraticCurveTo(-w, w, -w, w - r)
    s.lineTo(-w, -w + r)
    s.quadraticCurveTo(-w, -w, -w + r, -w)
    const g = new THREE.ExtrudeGeometry(s, { depth: H, bevelEnabled: false, curveSegments: 6, steps: 12 })
    g.rotateX(-Math.PI / 2)
    const p = g.attributes.position as THREE.BufferAttribute
    const uv = g.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i)
      const k = 1 - 0.28 * (y / H)
      p.setX(i, p.getX(i) * k)
      p.setZ(i, p.getZ(i) * k)
      uv.setXY(i, (Math.atan2(p.getZ(i), p.getX(i)) / (Math.PI * 2)) * 2.2, y / 25.6)
    }
    g.computeVertexNormals()
    return g
  }, [])
  const shell = useMemo(() => {
    const m = (mats.glass as THREE.MeshStandardMaterial).clone()
    m.transparent = true
    m.opacity = 0.86
    m.color = new THREE.Color('#d6efff')
    m.emissiveIntensity = 0.9
    m.metalness = 0.55
    m.depthWrite = false
    return m
  }, [mats])
  const colMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#35CDA2', toneMapped: false, transparent: true, opacity: 0.55, depthWrite: false }), [])
  const crownMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#35CDA2', toneMapped: false }), [])
  const ringMats = useMemo(() => [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: '#65DDE6', toneMapped: false, transparent: true, opacity: 0.85, side: THREE.DoubleSide })), [])
  const reserveMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color('#E8B75A').multiplyScalar(2), toneMapped: false }), [])
  const col = useRef<THREE.Mesh>(null)
  const rings = useRef<THREE.Group>(null)
  const target = useRef(0)
  const toH = (m: Minor) => Math.max(0.8, Math.min(H - 6, (m / Math.max(1, scale)) * (H - 10)))
  target.current = cash <= 0 ? 0.6 : toH(cash)
  const resH = toH(reserve)
  useFrame((_, dt) => {
    const c = new THREE.Color(LEVEL[level])
    colMat.color.copy(c).multiplyScalar(2.2)
    crownMat.color.copy(c).multiplyScalar(2.6)
    if (col.current) {
      const cur = col.current.scale.y
      const nx = reduced ? target.current : cur + (target.current - cur) * Math.min(1, dt * 4)
      col.current.scale.y = Math.max(0.01, nx)
      col.current.position.y = 3 + nx / 2
    }
    if (rings.current && !reduced) rings.current.children.forEach((r, i) => (r.rotation.z += dt * (i % 2 ? -0.25 : 0.35)))
    ringMats[0].color.copy(c).multiplyScalar(1.8)
  })
  const crates = useMemo(() => {
    const out: { x: number; y: number; z: number; res: boolean }[] = []
    const unit = Math.max(1, reserve / 3)
    const spend = Math.max(0, Math.min(12, Math.round((cash - reserve) / unit)))
    for (let k = 0; k < 3 + spend; k++) {
      const a = (k / 15) * Math.PI * 2 + 0.4
      out.push({ x: Math.cos(a) * 12.2, y: 0.8, z: Math.sin(a) * 12.2, res: k < 3 })
    }
    return out
  }, [cash, reserve])
  return (
    <group onClick={(e) => (e.stopPropagation(), onSelect())}>
      <mesh position={[0, 0.9, 0]} material={mats.stone} castShadow receiveShadow>
        <cylinderGeometry args={[11, 12, 1.6, 48]} />
      </mesh>
      <mesh position={[0, 2.2, 0]} material={mats.dark} castShadow>
        <cylinderGeometry args={[9.6, 10.2, 1.2, 48]} />
      </mesh>
      <mesh geometry={shaft} position={[0, 2.8, 0]} material={shell} castShadow />
      <mesh ref={col} position={[0, 3, 0]} material={colMat}>
        <cylinderGeometry args={[2.1, 2.1, 1, 24]} />
      </mesh>
      <mesh position={[0, 3 + resH, 0]} rotation={[Math.PI / 2, 0, 0]} material={reserveMat}>
        <torusGeometry args={[6.4 - 1.7 * (resH / H), 0.28, 8, 48]} />
      </mesh>
      <mesh position={[0, H + 3.4, 0]} rotation={[Math.PI / 2, 0, 0]} material={crownMat}>
        <torusGeometry args={[4.6, 0.45, 10, 48]} />
      </mesh>
      <mesh position={[0, H + 7, 0]} material={crownMat}>
        <coneGeometry args={[1.2, 7, 12]} />
      </mesh>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} position={[Math.cos((i * Math.PI) / 2 + Math.PI / 4) * 6.6, 3 + (H - 10) / 2, Math.sin((i * Math.PI) / 2 + Math.PI / 4) * 6.6]} material={mats.glowCyan}>
          <boxGeometry args={[0.35, H - 10, 0.35]} />
        </mesh>
      ))}
      <group ref={rings} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.42, 0]}>
        {[13.4, 15.2, 17.2].map((r, i) => (
          <mesh key={r} material={ringMats[i]}>
            <ringGeometry args={[r, r + (i === 0 ? 0.55 : 0.28), 96, 1, i * 0.6, Math.PI * (i === 0 ? 2 : 1.6)]} />
          </mesh>
        ))}
      </group>
      {crates.map((c, i) => (
        <mesh key={i} position={[c.x, c.y + 1.6, c.z]} rotation={[0, -Math.atan2(c.z, c.x), 0]} castShadow>
          <boxGeometry args={[2, 1.6, 2]} />
          <meshStandardMaterial color={c.res ? '#3d73e0' : '#e2c2a0'} roughness={0.6} emissive={c.res ? '#1b3c8a' : '#3a2c18'} />
        </mesh>
      ))}
      {selected && (
        <mesh position={[0, 0.5, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[19, 20.2, 96]} />
          <meshBasicMaterial color={new THREE.Color('#ffffff').multiplyScalar(2)} toneMapped={false} />
        </mesh>
      )}
    </group>
  )
}
