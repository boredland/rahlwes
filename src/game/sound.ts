import { TUNES, hertz, quaverSeconds, soundsAt, type Tune, type TuneId } from './music'

/**
 * Music and effects are computed in the browser: no audio files to load, and nobody's rights to clear.
 */

type Ctx = BaseAudioContext

interface Tone {
  at: number
  from: number
  to?: number
  length: number
  volume: number
  type?: OscillatorType
  /** Cuts the edge off square and sawtooth waves. */
  lowpass?: number
}

function envelope(ctx: Ctx, at: number, length: number, volume: number) {
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  return gain
}

function filtered(ctx: Ctx, out: AudioNode, type: BiquadFilterType, frequency: number) {
  const filter = ctx.createBiquadFilter()
  filter.type = type
  filter.frequency.value = frequency
  filter.connect(out)
  return filter
}

function tone(ctx: Ctx, out: AudioNode, { at, from, to, length, volume, type = 'triangle', lowpass }: Tone) {
  const osc = ctx.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(from, at)
  if (to) osc.frequency.exponentialRampToValueAtTime(to, at + length)
  const gain = envelope(ctx, at, length, volume)
  osc.connect(gain).connect(lowpass ? filtered(ctx, out, 'lowpass', lowpass) : out)
  osc.start(at)
  osc.stop(at + length + 0.02)
}

const hisses = new WeakMap<Ctx, AudioBuffer>()
function hiss(ctx: Ctx) {
  let buffer = hisses.get(ctx)
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    hisses.set(ctx, buffer)
  }
  return buffer
}

function noise(ctx: Ctx, out: AudioNode, at: number, length: number, volume: number, band: number) {
  const source = ctx.createBufferSource()
  source.buffer = hiss(ctx)
  const gain = envelope(ctx, at, length, volume)
  source.connect(gain).connect(filtered(ctx, out, 'bandpass', band))
  source.start(at, Math.random() * 0.5, length + 0.02)
}

/** Notes one after the other, as MIDI numbers. */
const run = (ctx: Ctx, out: AudioNode, at: number, notes: number[], gap: number, volume: number, type?: OscillatorType) =>
  notes.forEach((note, i) => tone(ctx, out, { at: at + i * gap, from: hertz(note), length: gap * 2.2, volume, type, lowpass: type && 2400 }))

export const EFFECTS = {
  tick: (c, o, t) => noise(c, o, t, 0.04, 0.5, 2600),
  page: (c, o, t) => {
    noise(c, o, t, 0.16, 0.5, 3200)
    noise(c, o, t + 0.09, 0.2, 0.4, 1900)
  },
  good: (c, o, t) => run(c, o, t, [76, 81], 0.09, 0.3),
  bad: (c, o, t) => run(c, o, t, [57, 53], 0.13, 0.16, 'square'),
  jump: (c, o, t) => tone(c, o, { at: t, from: 260, to: 560, length: 0.14, volume: 0.3, type: 'square', lowpass: 1800 }),
  spring: (c, o, t) => tone(c, o, { at: t, from: 180, to: 1100, length: 0.32, volume: 0.55 }),
  clip: (c, o, t) => run(c, o, t, [88, 95], 0.05, 0.16),
  stomp: (c, o, t) => {
    tone(c, o, { at: t, from: 210, to: 55, length: 0.16, volume: 0.6, type: 'sine' })
    noise(c, o, t, 0.09, 0.5, 1300)
  },
  smash: (c, o, t) => {
    noise(c, o, t, 0.25, 0.7, 900)
    tone(c, o, { at: t, from: 160, to: 45, length: 0.25, volume: 0.6, type: 'sine' })
  },
  bump: (c, o, t) => tone(c, o, { at: t, from: 300, to: 90, length: 0.25, volume: 0.35, type: 'square', lowpass: 1200 }),
  tea: (c, o, t) => run(c, o, t, [72, 76, 79, 84, 88], 0.06, 0.24),
  checkpoint: (c, o, t) => {
    noise(c, o, t, 0.05, 0.6, 1600)
    noise(c, o, t + 0.08, 0.06, 0.6, 1100)
    run(c, o, t + 0.12, [79], 0.12, 0.24)
  },
  filter: (c, o, t) => {
    run(c, o, t, [67, 72, 76, 79], 0.08, 0.28)
    tone(c, o, { at: t + 0.1, from: 700, to: 120, length: 0.7, volume: 0.14, type: 'sine' })
  },
  locked: (c, o, t) => run(c, o, t, [50, 50], 0.1, 0.16, 'square'),
  doorRight: (c, o, t) => run(c, o, t, [69, 74, 78], 0.09, 0.28),
  doorWrong: (c, o, t) => run(c, o, t, [56, 55, 54], 0.11, 0.16, 'square'),
  drowned: (c, o, t) => {
    for (const [i, from] of [420, 340, 270, 210].entries()) tone(c, o, { at: t + i * 0.09, from, to: from * 1.6, length: 0.1, volume: 0.3, type: 'sine' })
  },
  fell: (c, o, t) => tone(c, o, { at: t, from: 700, to: 90, length: 0.5, volume: 0.45 }),
  rolled: (c, o, t) => {
    tone(c, o, { at: t, from: 110, to: 36, length: 0.5, volume: 0.7, type: 'sine' })
    noise(c, o, t, 0.4, 0.5, 400)
  },
  lift: (c, o, t) => run(c, o, t, [84, 79], 0.28, 0.24),
  done: (c, o, t) => run(c, o, t, [72, 72, 76, 79, 84], 0.12, 0.28),
} satisfies Record<string, (ctx: Ctx, out: AudioNode, at: number) => void>
export type Effect = keyof typeof EFFECTS

/** Schedules one quaver of a tune. */
export function playStep(ctx: Ctx, out: AudioNode, tune: Tune, step: number, at: number) {
  const quaver = quaverSeconds(tune)
  const start = at + (step % 2 ? tune.swing * quaver : 0)
  for (const { kind, note, length } of soundsAt(tune, step)) {
    if (kind === 'beat') {
      if (note === 'k') tone(ctx, out, { at: start, from: 130, to: 48, length: 0.13, volume: 0.4, type: 'sine' })
      if (note === 't') noise(ctx, out, start, 0.03, 0.28, 3400)
      if (note === 'b') tone(ctx, out, { at: start, from: 2093, length: 0.7, volume: 0.06, type: 'sine' })
      continue
    }
    const from = hertz(note as number)
    if (kind === 'bass') tone(ctx, out, { at: start, from, length: quaver * length * 0.95, volume: 0.42 })
    else if (kind === 'chord') tone(ctx, out, { at: start, from, length: 0.16, volume: 0.09 })
    else if (tune.voice === 'pluck') tone(ctx, out, { at: start, from, length: Math.max(0.35, quaver * length * 1.4), volume: 0.24 })
    else tone(ctx, out, { at: start, from, length: quaver * length * 1.1, volume: 0.1, type: 'square', lowpass: 2200 })
  }
}

let ctx: AudioContext | undefined
let master: AudioNode | undefined
let track: { id: TuneId; out: GainNode; step: number; next: number } | undefined
let wanted: { id: TuneId; level: number } | undefined
let on = true
let hushed = false

export const canSound = () => typeof AudioContext === 'function'
export const isOn = () => on

const level = () => (wanted ? TUNES[wanted.id].volume * wanted.level * (hushed ? 0 : 1) : 0)

/** Browsers refuse sound before a click or key, so this is called from one. It also revives iOS after a call. */
export function wake() {
  if (!on || !canSound() || document.hidden) return
  if (!ctx) {
    ctx = new AudioContext()
    // Several effects at once would clip without it.
    const limit = ctx.createDynamicsCompressor()
    limit.connect(ctx.destination)
    master = limit
    setInterval(schedule, 100)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void ctx!.suspend()
      else wake()
    })
  }
  if (ctx.state !== 'running') void ctx.resume()
  startTrack()
}

function startTrack() {
  if (!ctx || !master || !wanted) return
  const now = ctx.currentTime
  if (track?.id !== wanted.id) {
    if (track) {
      const old = track.out
      old.gain.setTargetAtTime(0, now, 0.08)
      setTimeout(() => old.disconnect(), 800)
    }
    const out = ctx.createGain()
    out.gain.value = 0
    out.connect(master)
    track = { id: wanted.id, out, step: 0, next: now + 0.15 }
  }
  track.out.gain.setTargetAtTime(level(), now, 0.08)
}

/** Timers are too coarse for rhythm, so notes are booked ahead on the audio clock, which stops when muted. */
function schedule() {
  if (!ctx || ctx.state !== 'running' || !track || hushed) return
  const tune = TUNES[track.id]
  if (track.next < ctx.currentTime) track.next = ctx.currentTime + 0.05
  while (track.next < ctx.currentTime + 0.35) {
    playStep(ctx, track.out, tune, track.step++, track.next)
    track.next += quaverSeconds(tune)
  }
}

export function music(id: TuneId, volume = 1) {
  wanted = { id, level: volume }
  startTrack()
}

/** Silences the music while a level is paused. */
export function hush(quiet: boolean) {
  hushed = quiet
  startTrack()
}

export function effect(id: Effect) {
  if (!on || !ctx || !master || ctx.state === 'suspended') return
  EFFECTS[id](ctx, master, ctx.currentTime + 0.01)
}

export function setOn(next: boolean) {
  on = next
  if (on) wake()
  else void ctx?.suspend()
}
