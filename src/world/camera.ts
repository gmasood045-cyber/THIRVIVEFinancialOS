/** Minimal surface of the camera-controls instance used by DOM controls (zoom, rotate, home, focus). */
export interface CamHandle {
  setLookAt(px: number, py: number, pz: number, tx: number, ty: number, tz: number, animate?: boolean): Promise<void>
  dolly(d: number, animate?: boolean): Promise<void>
  rotate(az: number, polar: number, animate?: boolean): Promise<void>
  moveTo(x: number, y: number, z: number, animate?: boolean): Promise<void>
}
export const camera: { controls: CamHandle | null } = { controls: null }
export const HOME = { pos: [228, 214, 344] as [number, number, number], target: [0, -6, 8] as [number, number, number] }
export const MOBILE_HOME = { pos: [150, 250, 330] as [number, number, number], target: [0, 0, 0] as [number, number, number] }
