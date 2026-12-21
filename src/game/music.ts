/**
 * The tunes, as text: one string per bar, eight quavers each. A dot is a rest, a dash holds the note
 * before it. Written for this game; the title is a joke about a film, its music must not be.
 */
export interface Tune {
  bpm: number
  /** How far the off-beat quaver comes late, as a share of a quaver. */
  swing: number
  volume: number
  voice: 'pluck' | 'reed'
  chords: string
  lead: string[]
  /** k: stamp, t: typewriter key, b: the bell at the end of its line. Repeats. */
  beat: string[]
}

export const TUNES = {
  archive: {
    bpm: 104,
    swing: 0.3,
    volume: 0.5,
    voice: 'pluck',
    chords: 'Am Am Dm Am F Dm E E Am Am Dm C F Dm E Am',
    lead: [
      'A4 . C5 . E5 . C5 .', 'B4 C5 B4 . A4 - - .', 'D5 . F5 . A5 . F5 .', 'E5 - - . C5 . . .',
      'A4 . C5 . F5 . E5 .', 'D5 . F5 E5 D5 . A4 .', 'B4 . D5 . G#4 . B4 .', 'E5 - - - . . . .',
      'A4 . C5 . E5 . A5 .', 'G5 E5 C5 . E5 - - .', 'F5 . D5 . A4 . D5 .', 'E5 - G4 . C5 - - .',
      'F5 . E5 F5 A5 . F5 .', 'D5 . C5 D5 F5 . D5 .', 'E5 . D5 . B4 . G#4 .', 'A4 - - - . . . .',
    ],
    beat: ['k . t . . . t .', 'k . t t . t t .', 'k . t . . . t .', 'k . t t . . b .'],
  },
  flood: {
    bpm: 138,
    swing: 0,
    volume: 0.5,
    voice: 'reed',
    chords: 'C F F G Am F G G C Em F C F G C C',
    lead: [
      'G4 . C5 E5 . C5 G4 .', 'A4 . C5 . A4 - - .', 'A4 . C5 F5 . C5 A4 .', 'B4 . D5 . G5 - - .',
      'E5 . C5 A4 . C5 E5 .', 'F5 . C5 . A4 - - .', 'G4 A4 B4 D5 . B4 D5 .', 'G5 - - . D5 . B4 .',
      'C5 . E5 G5 . E5 C5 .', 'B4 . E5 . G5 - - .', 'A5 . F5 C5 . F5 A5 .', 'G5 . E5 . C5 - - .',
      'F5 . A4 C5 . F5 E5 .', 'D5 . B4 G4 . B4 D5 .', 'C5 . G4 . E4 . G4 .', 'C5 - - - . . . .',
    ],
    beat: ['k . t t k . t .', 'k . t t k . t .', 'k . t t k . t .', 'k . t t k t t t'],
  },
  stacks: {
    bpm: 156,
    swing: 0,
    volume: 0.5,
    voice: 'reed',
    chords: 'Dm Dm Gm Dm Bb Gm A A Dm C Bb A Gm Dm A Dm',
    lead: [
      'D5 D5 . D5 F5 . D5 .', 'A4 . D5 . F5 E5 D5 .', 'G4 G4 . Bb4 D5 . Bb4 .', 'A4 . . . D5 - - .',
      'Bb4 Bb4 . D5 F5 . D5 .', 'G5 . F5 . D5 . Bb4 .', 'A4 . C#5 . E5 . G5 .', 'A5 - - . E5 . C#5 .',
      'D5 . F5 . A5 . F5 .', 'C5 . E5 . G5 . E5 .', 'Bb4 . D5 . F5 . D5 .', 'A4 . C#5 . E5 - - .',
      'G5 G5 . F5 D5 . Bb4 .', 'F5 F5 . E5 D5 . A4 .', 'E5 . C#5 . A4 . C#5 .', 'D5 - - - . . . .',
    ],
    beat: ['k t t t k t t t', 'k t t t k t k t'],
  },
  finale: {
    bpm: 92,
    swing: 0.3,
    volume: 0.5,
    voice: 'pluck',
    chords: 'A A D A D Bm E A',
    lead: [
      'A4 . C#5 . E5 . C#5 .', 'B4 C#5 B4 . A4 - - .', 'D5 . F#5 . A5 . F#5 .', 'E5 - - . C#5 . . .',
      'F#5 . E5 F#5 A5 . F#5 .', 'D5 . C#5 D5 F#5 . D5 .', 'E5 . D5 . B4 . G#4 .', 'A4 - - - . . . .',
    ],
    beat: ['k . t . . . t .', 'k . t t . . b .'],
  },
} as const satisfies Record<string, Tune>
export type TuneId = keyof typeof TUNES

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** MIDI number of a note such as `C#5`. */
export function midi(note: string): number {
  const [, letter, sign, octave] = /^([A-G])([#b]?)(\d)$/.exec(note) ?? []
  if (!letter) throw new Error(`Not a note: ${note}`)
  return STEPS[letter] + (sign === '#' ? 1 : sign === 'b' ? -1 : 0) + (Number(octave) + 1) * 12
}

export const hertz = (note: number) => 440 * 2 ** ((note - 69) / 12)

export interface Sound {
  kind: 'lead' | 'bass' | 'chord' | 'beat'
  /** MIDI number, or the letter of the beat. */
  note: number | string
  /** In quavers. */
  length: number
}

/** What sounds on one quaver. The melody pauses every other time round, or it wears thin in a long scene. */
export function soundsAt(tune: Tune, step: number): Sound[] {
  const bars = tune.lead.length
  const bar = Math.floor(step / 8) % bars
  const quaver = step % 8
  const tokens = tune.lead[bar].split(' ')
  const sounds: Sound[] = []

  if (Math.floor(step / (bars * 8)) % 2 === 0 && /^[A-G]/.test(tokens[quaver])) {
    let length = 1
    while (tokens[quaver + length] === '-') length++
    sounds.push({ kind: 'lead', note: midi(tokens[quaver]), length })
  }

  const chord = tune.chords.split(' ')[bar]
  const minor = chord.endsWith('m')
  const root = midi(`${minor ? chord.slice(0, -1) : chord}2`)
  if (quaver === 0) sounds.push({ kind: 'bass', note: root, length: 2 })
  if (quaver === 4) sounds.push({ kind: 'bass', note: root + (root > 43 ? -5 : 7), length: 2 })
  if (quaver === 2 || quaver === 6) for (const up of [0, minor ? 3 : 4, 7]) sounds.push({ kind: 'chord', note: root + 12 + up, length: 1 })

  const beat = tune.beat[bar % tune.beat.length].split(' ')[quaver]
  if (beat !== '.') sounds.push({ kind: 'beat', note: beat, length: 1 })
  return sounds
}

export const quaverSeconds = (tune: Tune) => 30 / tune.bpm
