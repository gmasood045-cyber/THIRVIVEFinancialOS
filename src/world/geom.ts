// Geometry helpers + a material-keyed batcher: thousands of building parts merge into a handful of draw calls.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Box whose UVs are scaled to world size so window grids stay consistent across buildings. */
export function boxUV(w: number, h: number, d: number, cellW: number, cellH: number, ox = 0, oy = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d)
  const uv = g.attributes.uv as THREE.BufferAttribute
  const faces: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]
  for (let f = 0; f < 6; f++) {
    const [fw, fh] = faces[f]
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k
      uv.setXY(i, uv.getX(i) * (fw / cellW) + ox, uv.getY(i) * (fh / cellH) + oy)
    }
  }
  return g
}

/** Gable roof prism (ridge along x). */
export function gableRoof(w: number, d: number, h: number): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-d / 2 - 0.3, 0)
  s.lineTo(d / 2 + 0.3, 0)
  s.lineTo(0, h)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: w + 0.6, bevelEnabled: false })
  g.translate(0, 0, -(w + 0.6) / 2)
  g.rotateY(Math.PI / 2)
  return g
}

/** Hyperboloid cooling tower via lathe. */
export function coolingTower(r: number, h: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = []
  for (let i = 0; i <= 12; i++) {
    const t = i / 12
    const rr = r * (0.62 + 0.38 * Math.pow((t - 0.68) / 0.68, 2))
    pts.push(new THREE.Vector2(rr, t * h))
  }
  return new THREE.LatheGeometry(pts, 32)
}

export function ensureIndexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (g.index) return g
  const n = g.attributes.position.count
  const idx = new Array(n)
  for (let i = 0; i < n; i++) idx[i] = i
  g.setIndex(idx)
  return g
}

function normalize(g: THREE.BufferGeometry): THREE.BufferGeometry {
  let out = ensureIndexed(g)
  if (!out.attributes.uv) {
    const n = out.attributes.position.count
    out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2))
  }
  if (!out.attributes.normal) out.computeVertexNormals()
  for (const k of Object.keys(out.attributes)) if (!['position', 'normal', 'uv'].includes(k)) out.deleteAttribute(k)
  out.groups = []
  out = out.index ? out : ensureIndexed(out)
  return out
}

const M = new THREE.Matrix4()
const Q = new THREE.Quaternion()
const E = new THREE.Euler()
const V = new THREE.Vector3()
const S = new THREE.Vector3()

export class Batcher {
  parts = new Map<string, THREE.BufferGeometry[]>()
  add(key: string, g: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0) {
    M.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, 0)), S.set(sx, sy, sz))
    const gg = normalize(g.clone())
    gg.applyMatrix4(M)
    const arr = this.parts.get(key)
    if (arr) arr.push(gg)
    else this.parts.set(key, [gg])
    return this
  }
  build(): { key: string; geometry: THREE.BufferGeometry }[] {
    const out: { key: string; geometry: THREE.BufferGeometry }[] = []
    for (const [key, gs] of this.parts) {
      const m = mergeGeometries(gs, false)
      if (m) {
        m.computeBoundingSphere()
        out.push({ key, geometry: m })
      }
      gs.forEach((g) => g.dispose())
    }
    return out
  }
}
