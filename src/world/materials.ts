import * as THREE from 'three'
import { asphaltTexture, concreteTextures, glassTextures, grassTexture, houseTextures, plazaTexture, ribTexture, roofTexture, soilTexture, woodTexture } from './textures.ts'

let cache: Record<string, THREE.Material> | null = null

const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p)
const glow = (c: string, k = 2.2) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false })

/** PBR material library shared by Cash World, the HQ hologram and Decision Lab miniatures. */
export function materials(): Record<string, THREE.Material> {
  if (cache) return cache
  const g = glassTextures()
  const c = concreteTextures('#d8cfc1', 'concA')
  const cw = concreteTextures('#ece8e0', 'concW')
  const cr = concreteTextures('#cdb79c', 'concR')
  const h = houseTextures()
  const rep = (t: THREE.Texture, x: number, y: number) => {
    const tt = t.clone()
    tt.repeat.set(x, y)
    tt.needsUpdate = true
    return tt
  }
  cache = {
    glass: std({ map: g.map, emissiveMap: g.emissive, emissive: new THREE.Color('#ffd7a0'), emissiveIntensity: 1.25, metalness: 0.45, roughness: 0.14, envMapIntensity: 2.2 }),
    conc: std({ map: c.map, emissiveMap: c.emissive, emissive: new THREE.Color('#ffc884'), emissiveIntensity: 1.15, roughness: 0.82, metalness: 0.02 }),
    concW: std({ map: cw.map, emissiveMap: cw.emissive, emissive: new THREE.Color('#ffd49a'), emissiveIntensity: 1.1, roughness: 0.7, metalness: 0.02 }),
    concR: std({ map: cr.map, emissiveMap: cr.emissive, emissive: new THREE.Color('#ffc07a'), emissiveIntensity: 1.1, roughness: 0.85 }),
    house: std({ map: h.map, emissiveMap: h.emissive, emissive: new THREE.Color('#ffc884'), emissiveIntensity: 0.9, roughness: 0.85 }),
    lobby: std({ color: '#ffe3b8', emissive: new THREE.Color('#ffb85c'), emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.2 }),
    roof: std({ map: roofTexture(), color: '#8a9099', roughness: 0.95 }),
    parapet: std({ color: '#a7adb5', roughness: 0.8 }),
    slate: std({ color: '#3d4452', roughness: 0.75 }),
    terra: std({ color: '#a4553a', roughness: 0.8 }),
    metal: std({ color: '#a8b0ba', roughness: 0.45, metalness: 0.6 }),
    rib: std({ map: ribTexture(), color: '#c9d2dc', roughness: 0.55, metalness: 0.45 }),
    blueAccent: std({ color: '#2c5fb8', roughness: 0.5, metalness: 0.3 }),
    skylight: std({ color: '#cfe8ff', emissive: new THREE.Color('#9fd0ff'), emissiveIntensity: 0.6, roughness: 0.2 }),
    dark: std({ color: '#1c2331', roughness: 0.6, metalness: 0.3 }),
    stone: std({ color: '#ddd5c6', roughness: 0.75 }),
    dome: std({ color: '#7fb4c8', roughness: 0.35, metalness: 0.55, envMapIntensity: 1.4 }),
    labGlass: new THREE.MeshPhysicalMaterial({ color: '#9ad7ff', roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.42, envMapIntensity: 1.8, clearcoat: 1, side: THREE.DoubleSide }),
    white: std({ color: '#f2f4f7', roughness: 0.5 }),
    red: std({ color: '#c8392b', roughness: 0.6 }),
    tank: std({ color: '#e7ebef', roughness: 0.4, metalness: 0.4 }),
    contRed: std({ color: '#a83a2c', roughness: 0.7, metalness: 0.3 }),
    contBlue: std({ color: '#2d5d9a', roughness: 0.7, metalness: 0.3 }),
    contGray: std({ color: '#7d858f', roughness: 0.7, metalness: 0.3 }),
    contOrange: std({ color: '#d27a2c', roughness: 0.7, metalness: 0.3 }),
    water: std({ color: '#1f4f7a', roughness: 0.08, metalness: 0.75, envMapIntensity: 2 }),
    glowCyan: glow('#5fe6f0', 2.6),
    glowWarm: glow('#ffc070', 1.8),
    glowViolet: glow('#a98bff', 2.4),
    walkLight: std({ color: '#b9b4aa', roughness: 0.9 }),
    asphalt: std({ map: rep(asphaltTexture(), 1, 1), color: '#cfd3d8', roughness: 0.92 }),
    walk: std({ color: '#a9a49a', roughness: 0.9 }),
    curb: std({ color: '#d1ccc2', roughness: 0.8 }),
    marking: std({ color: '#f4f1e8', roughness: 0.6, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.08 }),
    plaza: std({ map: rep(plazaTexture(), 1, 1), color: '#9d9a93', roughness: 0.88 }),
    plazaDark: std({ map: rep(plazaTexture(), 6, 6), color: '#9aa4b4', roughness: 0.55, metalness: 0.2 }),
    path: std({ color: '#cbbfa6', roughness: 0.95 }),
    grassLot: std({ map: rep(grassTexture(), 1, 1), color: '#d2e4c6', roughness: 1 }),
    grass: std({ map: rep(grassTexture(), 14, 10), color: '#b9d3a8', roughness: 1 }),
    soil: std({ map: rep(soilTexture(), 3, 1), roughness: 1 }),
    wood: std({ map: woodTexture(), color: '#c8a888', roughness: 0.8 }),
    steel: std({ color: '#3a3f48', roughness: 0.4, metalness: 0.8 }),
  }
  return cache
}
