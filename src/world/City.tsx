import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { DistrictId } from '../core/types.ts'
import { buildCity, type Inst } from './cityBuilder.ts'
import { materials } from './materials.ts'
import { D, W } from './layout.ts'
import { glowTexture } from './textures.ts'

let CITY: ReturnType<typeof buildCity> | null = null
export const getCity = () => (CITY ??= buildCity())

function Instanced({ geometry, material, items, color, castShadow = true, yOff = 0 }: { geometry: THREE.BufferGeometry; material: THREE.Material; items: Inst[]; color?: (i: Inst) => THREE.Color; castShadow?: boolean; yOff?: number }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const m = ref.current
    if (!m) return
    const o = new THREE.Object3D()
    items.forEach((it, i) => {
      o.position.set(it.x, it.y + yOff, it.z)
      o.rotation.set(0, it.ry, 0)
      o.scale.setScalar(it.s)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
      if (color) m.setColorAt(i, color(it))
    })
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    m.computeBoundingSphere()
  }, [items, color, yOff])
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} castShadow={castShadow} receiveShadow frustumCulled={false} />
}

const GREENS = ['#3f7a3a', '#4f8a3f', '#2f6b3a', '#5a8f45', '#6d8f3a', '#3a6d4f', '#b07a35']

export default function City({ shadows, onDistrict, hovered, onHover }: { shadows: boolean; onDistrict: (d: DistrictId) => void; hovered: DistrictId | null; onHover: (d: DistrictId | null) => void }) {
  const city = getCity()
  const mats = materials()
  const g = useMemo(() => {
    const foliage = mergeGeometries([new THREE.IcosahedronGeometry(1.9, 1).translate(0, 4.2, 0), new THREE.IcosahedronGeometry(1.4, 1).translate(0.7, 5.6, 0.3)].map((x) => (x.index ? x.toNonIndexed() : x)), false)!
    const trunk = new THREE.CylinderGeometry(0.18, 0.28, 2.8, 6).translate(0, 1.4, 0)
    const carBody = new THREE.BoxGeometry(2.3, 0.75, 1.05).translate(0, 0.62, 0)
    const carCab = new THREE.BoxGeometry(1.25, 0.55, 0.92).translate(-0.12, 1.24, 0)
    const truckCab = new THREE.BoxGeometry(1.8, 2.1, 2.3).translate(3.4, 1.3, 0)
    const trailer = new THREE.BoxGeometry(5.6, 2.8, 2.4).translate(-0.6, 1.8, 0)
    const pole = new THREE.CylinderGeometry(0.09, 0.12, 4.4, 6).translate(0, 2.2, 0)
    const head = new THREE.BoxGeometry(1.2, 0.18, 0.4).translate(0.5, 4.4, 0)
    const pool = new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2).translate(0.9, 0.33, 0)
    return { foliage, trunk, carBody, carCab, truckCab, trailer, pole, head, pool }
  }, [])
  const extra = useMemo(
    () => ({
      foliage: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true }),
      trunk: new THREE.MeshStandardMaterial({ color: '#5a3f2c', roughness: 1 }),
      car: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0.6, envMapIntensity: 1.2 }),
      cab: new THREE.MeshStandardMaterial({ color: '#16202c', roughness: 0.1, metalness: 0.8 }),
      trailer: new THREE.MeshStandardMaterial({ color: '#f3f5f8', roughness: 0.6 }),
      lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd9a0').multiplyScalar(3), toneMapped: false }),
      pool: new THREE.MeshBasicMaterial({ map: glowTexture(), color: new THREE.Color('#ffb45e'), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }),
      highlight: new THREE.MeshBasicMaterial({ map: glowTexture(), color: new THREE.Color('#65DDE6'), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
    }),
    [],
  )
  const greens = useMemo(() => GREENS.map((c) => new THREE.Color(c)), [])
  const tint = useMemo(() => (i: Inst) => greens[Math.floor((i.c ?? 0) * greens.length)], [greens])
  const carC = useMemo(() => (i: Inst) => new THREE.Color(i.c ?? 0xffffff), [])
  useEffect(() => {
    for (const m of Object.values(mats)) {
      if ('envMapIntensity' in m) m.needsUpdate = true
    }
  }, [mats])
  return (
    <group>
      {/* Diorama: city slab with a soil cross-section on a timber and steel pedestal. */}
      <mesh position={[0, -0.05, 0]} receiveShadow material={mats.grass}>
        <boxGeometry args={[W + 10, 0.1, D + 10]} />
      </mesh>
      <mesh position={[0, -9.2, 0]} material={mats.soil}>
        <boxGeometry args={[W + 10, 18.2, D + 10]} />
      </mesh>
      <mesh position={[0, -19.4, 0]} material={mats.steel}>
        <boxGeometry args={[W + 18, 2.2, D + 18]} />
      </mesh>
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
        <group key={i} position={[sx * (W / 2 - 6), -20, sz * (D / 2 - 6)]}>
          <mesh position={[0, -55, 0]} material={mats.wood}>
            <boxGeometry args={[9, 110, 9]} />
          </mesh>
          <mesh position={[-sx * 40, -40, 0]} rotation={[0, 0, sx * 0.9]} material={mats.wood}>
            <boxGeometry args={[5, 100, 5]} />
          </mesh>
        </group>
      ))}
      {city.ground.map((p) => (
        <mesh key={p.key} geometry={p.geometry} material={mats[p.key] ?? mats.walk} receiveShadow />
      ))}
      {city.groups.map((grp) => (
        <group
          key={grp.district ?? 'filler'}
          userData={{ district: grp.district }}
          onClick={grp.district ? (e) => (e.stopPropagation(), onDistrict(grp.district!)) : undefined}
          onPointerOver={grp.district ? (e) => (e.stopPropagation(), onHover(grp.district)) : undefined}
          onPointerOut={grp.district ? () => onHover(null) : undefined}
        >
          {grp.parts.map((p) => (
            <mesh key={p.key} geometry={p.geometry} material={mats[p.key] ?? mats.conc} castShadow={shadows && !p.key.startsWith('glow')} receiveShadow />
          ))}
        </group>
      ))}
      <Instanced geometry={g.foliage} material={extra.foliage} items={city.trees} color={tint} castShadow={shadows} />
      <Instanced geometry={g.trunk} material={extra.trunk} items={city.trees} castShadow={false} />
      <Instanced geometry={g.carBody} material={extra.car} items={city.cars} color={carC} castShadow={false} />
      <Instanced geometry={g.carCab} material={extra.cab} items={city.cars} castShadow={false} />
      <Instanced geometry={g.trailer} material={extra.trailer} items={city.trucks} castShadow={shadows} />
      <Instanced geometry={g.truckCab} material={extra.car} items={city.trucks} color={carC} castShadow={false} />
      <Instanced geometry={g.pole} material={mats.steel} items={city.lamps} castShadow={false} />
      <Instanced geometry={g.head} material={extra.lamp} items={city.lamps} castShadow={false} />
      <Instanced geometry={g.pool} material={extra.pool} items={city.lamps} castShadow={false} />
      {hovered && <HoverPad d={hovered} mat={extra.highlight} />}
    </group>
  )
}

import { ANCHOR } from './layout.ts'
function HoverPad({ d, mat }: { d: DistrictId; mat: THREE.Material }) {
  const [x, z] = ANCHOR[d]
  return (
    <mesh position={[x, 0.45, z]} rotation={[-Math.PI / 2, 0, 0]} material={mat}>
      <planeGeometry args={[70, 50]} />
    </mesh>
  )
}
