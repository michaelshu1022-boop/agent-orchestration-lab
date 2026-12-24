/**
 * Pure Web Audio API tactile cue synthesizer (Teenage Engineering inspired).
 * Strictly muted by default; 100% safe in headless browsers / SSR without external audio assets.
 */

export type SoundCueKind =
  | 'start'
  | 'message'
  | 'chaos'
  | 'swap'
  | 'complete'
  | 'star'

let audioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  try {
    if (!audioCtx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext
      if (!Ctor) return null
      audioCtx = new Ctor()
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {})
    }
    return audioCtx
  } catch {
    return null
  }
}

function playTone(
  ctx: AudioContext,
  freqHz: number,
  durationSec: number,
  type: OscillatorType,
  gainPeak: number,
  delaySec = 0
): void {
  try {
    const startAt = ctx.currentTime + delaySec
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()

    osc.type = type
    osc.frequency.setValueAtTime(freqHz, startAt)

    gain.gain.setValueAtTime(0.0001, startAt)
    gain.gain.exponentialRampToValueAtTime(gainPeak, startAt + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec)

    osc.connect(gain)
    gain.connect(ctx.destination)

    osc.start(startAt)
    osc.stop(startAt + durationSec + 0.015)
  } catch {
    // Ignore audio context errors in restricted environments
  }
}

export function playCue(kind: SoundCueKind, enabled = false): void {
  if (!enabled) return
  const ctx = getAudioContext()
  if (!ctx) return

  switch (kind) {
    case 'start':
      playTone(ctx, 523.25, 0.065, 'triangle', 0.045, 0)
      playTone(ctx, 659.25, 0.08, 'triangle', 0.04, 0.05)
      break
    case 'message':
      playTone(ctx, 740, 0.045, 'sine', 0.025, 0)
      break
    case 'chaos':
      playTone(ctx, 220, 0.11, 'triangle', 0.055, 0)
      playTone(ctx, 174.61, 0.12, 'sine', 0.045, 0.055)
      break
    case 'swap':
      playTone(ctx, 587.33, 0.05, 'sine', 0.035, 0)
      playTone(ctx, 880, 0.06, 'sine', 0.03, 0.04)
      break
    case 'complete':
      playTone(ctx, 523.25, 0.075, 'triangle', 0.045, 0)
      playTone(ctx, 659.25, 0.075, 'triangle', 0.045, 0.065)
      playTone(ctx, 783.99, 0.11, 'sine', 0.05, 0.13)
      break
    case 'star':
      playTone(ctx, 659.25, 0.065, 'sine', 0.04, 0)
      playTone(ctx, 880, 0.07, 'sine', 0.042, 0.055)
      playTone(ctx, 1046.5, 0.13, 'triangle', 0.048, 0.11)
      break
  }
}
