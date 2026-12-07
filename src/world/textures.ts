// Original procedural textures (canvas-generated, no external assets). Window grids are lit pseudo-randomly
// with a seeded generator so every building reads as a distinct, inhabited structure at dusk.
import * as THREE from 'three'

let seed = 1337
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const cache = new Map<string, THREE.Texture>()

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!] as const
}
function tex(key: string, c: HTMLCanvasElement, srgb = true, repeat = true) {
  const t = new THREE.CanvasTexture(c)
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.anisotropy = 8
  cache.set(key, t)
  return t
}
const get = (k: string, f: () => THREE.Texture) => cache.get(k) ?? f()

/** Curtain-wall glass: 8 bays × 16 floors per repeat. Albedo + emissive (lit offices). */
export function glassTextures() {
  return {
    map: get('glass', () => {
      const [c, g] = canvas(256, 512)
      const grd = g.createLinearGradient(0, 0, 256, 512)
      grd.addColorStop(0, '#6f93b6')
      grd.addColorStop(1, '#3f6489')
      g.fillStyle = grd
      g.fillRect(0, 0, 256, 512)
      for (let f = 0; f < 16; f++)
        for (let b = 0; b < 8; b++) {
          const v = 30 + rnd() * 40
          g.fillStyle = `rgba(${150 + v},${190 + v},${225 + v * 0.3},${0.18 + rnd() * 0.22})`
          g.fillRect(b * 32 + 2, f * 32 + 4, 28, 24)
        }
      g.fillStyle = '#c9d4de'
      for (let b = 0; b <= 8; b++) g.fillRect(b * 32 - 1, 0, 2, 512)
      g.fillStyle = '#8fa1b3'
      for (let f = 0; f <= 16; f++) g.fillRect(0, f * 32 - 3, 256, 5)
      return tex('glass', c)
    }),
    emissive: get('glassE', () => {
      const [c, g] = canvas(256, 512)
      g.fillStyle = '#000'
      g.fillRect(0, 0, 256, 512)
      for (let f = 0; f < 16; f++) {
        const floorLit = rnd() < 0.35
        for (let b = 0; b < 8; b++) {
          if (!(floorLit ? rnd() < 0.85 : rnd() < 0.18)) continue
          const warm = rnd() < 0.8
          g.fillStyle = warm ? `rgb(${230 + rnd() * 25},${190 + rnd() * 40},${120 + rnd() * 50})` : `rgb(170,215,255)`
          g.globalAlpha = 0.55 + rnd() * 0.45
          g.fillRect(b * 32 + 3, f * 32 + 5, 26, 22)
        }
      }
      g.globalAlpha = 1
      return tex('glassE', c)
    }),
  }
}

/** Punched-window concrete / limestone facade: 6 bays × 10 floors. */
export function concreteTextures(tint = '#d9cfc0', key = 'conc') {
  return {
    map: get(key, () => {
      const [c, g] = canvas(256, 384)
      g.fillStyle = tint
      g.fillRect(0, 0, 256, 384)
      for (let i = 0; i < 2500; i++) {
        g.fillStyle = `rgba(0,0,0,${rnd() * 0.05})`
        g.fillRect(rnd() * 256, rnd() * 384, 2, 2)
      }
      for (let f = 0; f < 10; f++) {
        g.fillStyle = 'rgba(0,0,0,0.10)'
        g.fillRect(0, f * 38.4 + 34, 256, 3)
        for (let b = 0; b < 6; b++) {
          g.fillStyle = '#2c3b4f'
          g.fillRect(b * 42.66 + 9, f * 38.4 + 8, 25, 22)
          g.fillStyle = 'rgba(160,190,220,0.25)'
          g.fillRect(b * 42.66 + 9, f * 38.4 + 8, 25, 6)
          g.fillStyle = 'rgba(255,255,255,0.35)'
          g.fillRect(b * 42.66 + 7, f * 38.4 + 30, 29, 2)
        }
      }
      return tex(key, c)
    }),
    emissive: get(key + 'E', () => {
      const [c, g] = canvas(256, 384)
      g.fillStyle = '#000'
      g.fillRect(0, 0, 256, 384)
      for (let f = 0; f < 10; f++)
        for (let b = 0; b < 6; b++) {
          if (rnd() > 0.42) continue
          g.fillStyle = `rgb(${235 + rnd() * 20},${180 + rnd() * 45},${105 + rnd() * 50})`
          g.fillRect(b * 42.66 + 9, f * 38.4 + 8, 25, 22)
        }
      return tex(key + 'E', c)
    }),
  }
}

export function houseTextures() {
  return {
    map: get('house', () => {
      const [c, g] = canvas(128, 128)
      g.fillStyle = '#e8dfd2'
      g.fillRect(0, 0, 128, 128)
      g.fillStyle = '#3a4a5c'
      for (const [x, y] of [[18, 30], [74, 30], [18, 80], [74, 80]]) g.fillRect(x, y, 34, 24)
      g.fillStyle = '#6b4a35'
      g.fillRect(52, 84, 22, 44)
      return tex('house', c)
    }),
    emissive: get('houseE', () => {
      const [c, g] = canvas(128, 128)
      g.fillStyle = '#000'
      g.fillRect(0, 0, 128, 128)
      g.fillStyle = '#ffcf8a'
      for (const [x, y] of [[18, 30], [74, 80]]) g.fillRect(x, y, 34, 24)
      return tex('houseE', c)
    }),
  }
}

export function ribTexture() {
  return get('rib', () => {
    const [c, g] = canvas(128, 128)
    for (let x = 0; x < 128; x += 8) {
      g.fillStyle = '#7d8ea3'
      g.fillRect(x, 0, 5, 128)
      g.fillStyle = '#5f6f84'
      g.fillRect(x + 5, 0, 3, 128)
    }
    g.fillStyle = 'rgba(255,255,255,0.12)'
    g.fillRect(0, 0, 128, 10)
    return tex('rib', c)
  })
}

function noise(key: string, base: string, spots: string[], size = 256, n = 6000, srgb = true) {
  return get(key, () => {
    const [c, g] = canvas(size, size)
    g.fillStyle = base
    g.fillRect(0, 0, size, size)
    for (let i = 0; i < n; i++) {
      g.fillStyle = spots[i % spots.length]
      g.globalAlpha = 0.25 + rnd() * 0.35
      const r = 1 + rnd() * 2.4
      g.fillRect(rnd() * size, rnd() * size, r, r)
    }
    g.globalAlpha = 1
    return tex(key, c, srgb)
  })
}
export const asphaltTexture = () => noise('asphalt', '#2f343d', ['#3a404a', '#262a31', '#454b55'])
export const grassTexture = () => noise('grass', '#3f6b3a', ['#4f7e43', '#335a30', '#5a8a4a', '#2c4d2a'], 256, 9000)
export const roofTexture = () => noise('roof', '#5d636b', ['#6f757d', '#4c5158', '#7b8088'])
export const plazaTexture = () =>
  get('plaza', () => {
    const [c, g] = canvas(256, 256)
    g.fillStyle = '#b8b2a6'
    g.fillRect(0, 0, 256, 256)
    for (let x = 0; x < 256; x += 32)
      for (let y = 0; y < 256; y += 32) {
        g.fillStyle = (x + y) % 64 ? '#c4beb2' : '#aca598'
        g.fillRect(x + 1, y + 1, 30, 30)
      }
    return tex('plaza', c)
  })

/** Soil cross-section strata for the diorama edges (as in the Realistic Smart City reference). */
export const soilTexture = () =>
  get('soil', () => {
    const [c, g] = canvas(512, 128)
    const bands = ['#4a7a3a', '#5b3d26', '#6b4a2e', '#7a5634', '#5e4029', '#4c3322']
    const hs = [10, 18, 26, 24, 28, 22]
    let y = 0
    bands.forEach((b, i) => {
      g.fillStyle = b
      g.fillRect(0, y, 512, hs[i])
      y += hs[i]
    })
    for (let i = 0; i < 900; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(30,20,12,0.5)' : 'rgba(150,120,90,0.35)'
      const r = 1 + rnd() * 4
      g.beginPath()
      g.arc(rnd() * 512, 12 + rnd() * 116, r, 0, 7)
      g.fill()
    }
    return tex('soil', c)
  })

export const woodTexture = () =>
  get('wood', () => {
    const [c, g] = canvas(128, 512)
    g.fillStyle = '#3d2b1f'
    g.fillRect(0, 0, 128, 512)
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = `rgba(${90 + rnd() * 40},${60 + rnd() * 30},${40},${0.25 + rnd() * 0.3})`
      g.lineWidth = 1 + rnd() * 2
      g.beginPath()
      const x = rnd() * 128
      g.moveTo(x, 0)
      g.bezierCurveTo(x + rnd() * 10 - 5, 170, x + rnd() * 10 - 5, 340, x + rnd() * 6 - 3, 512)
      g.stroke()
    }
    return tex('wood', c)
  })

/** Glow sprite for light pools and packets. */
export const glowTexture = () =>
  get('glow', () => {
    const [c, g] = canvas(64, 64)
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    r.addColorStop(0, 'rgba(255,255,255,1)')
    r.addColorStop(0.25, 'rgba(255,255,255,0.45)')
    r.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = r
    g.fillRect(0, 0, 64, 64)
    return tex('glow', c, true, false)
  })
