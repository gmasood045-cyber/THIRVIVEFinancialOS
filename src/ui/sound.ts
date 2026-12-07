// Optional sound (off by default). Levels: 0 off, 1 key moments, 2 interactive. Never on hover/scroll/drag.
import { useStore } from '../state/store.ts'

let ctx: AudioContext | null = null
const NOTES: Record<string, [number, number][]> = { select: [[880, 0.05]], simulate: [[392, 0.1], [523, 0.12]], save: [[587, 0.12], [740, 0.18]], approve: [[523, 0.1], [784, 0.2]], verified: [[659, 0.1], [880, 0.24]], warn: [[220, 0.22]] }
export function cue(k: keyof typeof NOTES) {
  const { sound, volume } = useStore.getState().ui
  if (!sound || (k === 'select' && sound < 2)) return
  try {
    ctx ??= new AudioContext()
    let t = ctx.currentTime
    for (const [f, d] of NOTES[k]) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'sine'
      o.frequency.value = f
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(volume * 0.35, t + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, t + d)
      o.connect(g)
      g.connect(ctx.destination)
      o.start(t)
      o.stop(t + d + 0.02)
      t += d * 0.8
    }
  } catch {
    /* audio unavailable */
  }
}
