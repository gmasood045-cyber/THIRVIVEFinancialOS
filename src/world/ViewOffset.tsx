// Centers 3D content in the area not covered by the UI (KPI strip, inspector, dock) by offsetting the
// projection window, and widens the field of view so the scene fits that area. Labels use the same
// projection, so they follow automatically.
import { useThree } from '@react-three/fiber'
import { useEffect } from 'react'
import * as THREE from 'three'
import { safeRect } from './ScreenLabel.tsx'

export default function ViewOffset({ fit = 1.25 }: { fit?: number }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const size = useThree((s) => s.size)
  useEffect(() => {
    if (!(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return
    if (camera.userData.baseFov === undefined) camera.userData.baseFov = camera.fov
    let last = ''
    const apply = () => {
      const sr = safeRect()
      if (!sr) return
      const { l, r, t, b } = sr
      const W = size.width
      const H = size.height
      const key = [l, r, t, b, W, H].map(Math.round).join(',')
      if (key === last) return
      last = key
      const dx = W / 2 - (l + r) / 2
      const dy = H / 2 - (t + b) / 2
      const z = Math.min(1, Math.max(0.55, Math.max((r - l) / W, (b - t) / H) * fit))
      const base = camera.userData.baseFov as number
      camera.fov = (2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(base) / 2) / z) * 180) / Math.PI
      camera.setViewOffset(W, H, dx, dy, W, H)
      camera.updateProjectionMatrix()
    }
    apply()
    const id = setInterval(apply, 350)
    addEventListener('resize', apply)
    return () => {
      clearInterval(id)
      removeEventListener('resize', apply)
      camera.clearViewOffset()
      camera.fov = camera.userData.baseFov as number
      camera.updateProjectionMatrix()
    }
  }, [camera, size, fit])
  return null
}
