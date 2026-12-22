import { describe, expect, it } from 'vitest'
import { BODY, STEP, TILE, createBody, stepBody, type Body, type Grid, type Input } from '../src/game/physics'
import { LEVELS, type Entity } from '../src/game/levels'
import { createSim, stepSim } from '../src/game/sim'
import { BAG_ITEMS, BAG, LAST_STEP, MARKS, MARK_IDS, SCENES, bagMistakes, factsAt, hashFromStep, readName, search, stepFromHash } from '../src/game/state'
import { frenchSpaces, gameText } from '../src/game/text'
import { TUNES, hertz, midi, soundsAt, type Tune } from '../src/game/music'

const FRAMES = 6
const MOVES: Input[] = [-1, 0, 1].flatMap((dir) => [false, true].map((jump) => ({ left: dir < 0, right: dir > 0, jump })))

const key = (b: Body) =>
  ((((Math.round(b.x / 12) * 64 + Math.round(b.y / 12)) * 5 + Math.round(b.vx / 105) + 2) * 32 + Math.round(b.vy / 120) + 12) * 4 +
    Number(b.grounded) * 2 +
    Number(b.held))

const spot = (e: Entity) => ({ x: e.col * TILE + (TILE - BODY.w) / 2, y: (e.row + 1) * TILE - BODY.h })

/**
 * Plays the level with the real physics, trying every input every tenth of a second, and
 * returns the quickest time in seconds to touch each target tile.
 */
function explore(grid: Grid, from: Entity, targets: Entity[]): (number | undefined)[] {
  const start = spot(from)
  let front = [createBody(start.x, start.y)]
  const seen = new Set(front.map(key))
  const found: (number | undefined)[] = targets.map(() => undefined)
  for (let turn = 1; front.length && found.includes(undefined) && turn < 600; turn++) {
    const next: Body[] = []
    for (const body of front) {
      for (const input of MOVES) {
        const copy = { ...body }
        let lost = false
        for (let i = 0; i < FRAMES && !lost; i++) {
          stepBody(copy, input, grid)
          lost = copy.y > grid.rows * TILE
          targets.forEach((t, n) => {
            const overlaps =
              copy.x < (t.col + 1) * TILE && copy.x + BODY.w > t.col * TILE && copy.y < (t.row + 1) * TILE && copy.y + BODY.h > t.row * TILE
            if (overlaps) found[n] ??= turn * FRAMES * STEP
          })
        }
        const id = key(copy)
        if (lost || seen.has(id)) continue
        seen.add(id)
        next.push(copy)
      }
    }
    front = next
  }
  return found
}

const all = (id: 'flood' | 'stacks', kind: Entity['kind']) => LEVELS[id].entities.filter((e) => e.kind === kind)

describe('flood level', () => {
  const { grid, flood } = LEVELS.flood
  const [start] = all('flood', 'start')
  const [second, third] = all('flood', 'checkpoint')
  const filters = all('flood', 'filter').sort((a, b) => a.index - b.index)
  const [goal] = all('flood', 'goal')

  /** Seconds until the water of a phase reaches the feet of somebody standing on `floor`. */
  const dry = (phase: number, floor: number) => (flood![phase].from - floor) / flood![phase].rate

  it.each([
    ['start to the first filter', start, filters[0], 0, 480],
    ['first filter to the second checkpoint', filters[0], second, 1, 480],
    ['second checkpoint to the second filter', second, filters[1], 1, 360],
    ['second filter to the third checkpoint', filters[1], third, 2, 360],
    ['third checkpoint to the third filter', third, filters[2], 2, 320],
  ] as const)('%s can be done, with at least twice the quickest time', (_, from, to, phase, floor) => {
    const [time] = explore(grid, from, [to])
    expect(time).toBeDefined()
    expect(dry(phase, floor)).toBeGreaterThan(time! * 2)
  })

  it('goes from the last filter to the goal, and the water never reaches that floor', () => {
    expect(explore(grid, filters[2], [goal])[0]).toBeDefined()
    expect(flood![3].to).toBeGreaterThan(320)
  })

  it.each([
    ['first', second, filters[0]],
    ['second', third, filters[1]],
    ['third', goal, filters[2]],
  ] as const)('lets a player who missed the %s filter climb back to it', (_, from, filter) => {
    expect(explore(grid, from, [filter])[0]).toBeDefined()
  })
})

describe('stacks level', () => {
  const { grid, doors, ball } = LEVELS.stacks
  const starts = [...all('stacks', 'start'), ...all('stacks', 'checkpoint')]
  const allDoors = all('stacks', 'door')

  it.each([0, 1, 2])('offers three doors in sector %i, all of them reachable', (n) => {
    const from = starts[n].col
    const until = starts[n + 1].col
    const mine = allDoors.filter((d) => d.col > from && d.col < until)
    expect(mine.map((d) => d.index).sort()).toEqual([0, 1, 2])
    expect(mine.some((d) => d.index === doors![n].right)).toBe(true)
    expect(explore(grid, starts[n], mine).every((t) => t !== undefined)).toBe(true)
  })

  it.each([
    ['first', 3],
    ['second', 4],
  ])('leaves room ahead of the ball in the %s half of the chase', (_, n) => {
    const to = starts[n + 1] ?? all('stacks', 'goal')[0]
    const [time] = explore(grid, starts[n], [to])
    expect(time).toBeDefined()
    const distance = (to.col - starts[n].col) * TILE
    expect(ball!.delay + distance / ball!.speed).toBeGreaterThan(time! * 1.5)
  })
})

describe('stacks level under full rules', () => {
  it('sends a wrong door back to the start of its sector', () => {
    const sim = createSim(LEVELS.stacks)
    const wrong = sim.level.entities.find((e) => e.kind === 'door' && e.index !== LEVELS.stacks.doors![0].right)!
    Object.assign(sim.body, spot(wrong))
    stepSim(sim, MOVES[2])
    expect(sim.events).toContainEqual({ type: 'doorWrong' })
    expect(sim.spot).toBe(0)
    expect(sim.body.x).toBeCloseTo(spot(sim.spots[0]).x)
  })

  it('walls off every sector up to the ceiling, so a door is the only way on', () => {
    const { grid, entities } = LEVELS.stacks
    const flags = entities.filter((e) => e.kind === 'checkpoint').slice(0, 3)
    for (const flag of flags) expect(grid.tiles.every((row) => row[flag.col - 2] === '#')).toBe(true)
  })

  it('catches somebody who does not run', () => {
    const sim = createSim(LEVELS.stacks)
    sim.spot = 2
    const door = sim.level.entities.filter((e) => e.kind === 'door' && e.index === LEVELS.stacks.doors![2].right).at(-1)!
    Object.assign(sim.body, spot(door))
    stepSim(sim, MOVES[2])
    expect(sim.spot).toBe(3)
    let rolled = false
    for (let i = 0; i < 60 * 8 && !rolled; i++) {
      stepSim(sim, MOVES[2])
      rolled = sim.events.some((e) => e.type === 'rolled')
    }
    expect(rolled).toBe(true)
  })
})

describe('progress in the address', () => {
  it('restores every step from its own hash', () => {
    for (let step = 0; step <= LAST_STEP; step++) expect(stepFromHash(hashFromStep(step))).toBe(step)
  })

  it('starts at the title page for anything it does not know', () => {
    for (const hash of ['', '#', '#szene-9', '#szene-12', '#szene-x', '#kontakt']) expect(stepFromHash(hash)).toBe(0)
  })
})

describe('puzzles', () => {
  it('finds the file with the advice of the journal article: the name, and 20 years either side', () => {
    expect(search('name', 1887, 1927)).toBe('found')
    expect(search('name', 1907, 1907)).toBe('found')
  })

  it.each([
    ['name', NaN, 1927, 'noDates'],
    ['name', 0, 0, 'noDates'],
    ['name', 1927, 1887, 'reversed'],
    ['name', 1908, 1950, 'wrongYears'],
    ['name', 1500, 2000, 'tooWide'],
    ['pot', 1887, 1927, 'tooMany'],
    ['blue', 1887, 1927, 'tooManyBlue'],
  ] as const)('explains what is wrong with %s, %i to %i', (term, from, to, outcome) => {
    expect(search(term, from, to)).toBe(outcome)
  })

  it('has only one entry in the book of marks that looks like the stamp on the pot', () => {
    const looks = MARK_IDS.map((id) => JSON.stringify(MARKS[id]))
    expect(new Set(looks).size).toBe(MARK_IDS.length)
  })

  it('reads the name with or without the first name, umlaut or oe', () => {
    for (const name of ['Zuckerlöffel', ' emma zuckerlöffel ', 'Zuckerloeffel', 'Zuckerlo\u0308ffel', 'Zuckerloffel']) {
      expect(readName(name).right, name).toBe(true)
    }
    expect(readName('Zucknrlöffnl').letters.filter((ok) => !ok)).toHaveLength(2)
    expect(readName('Zuckerlöffels').right).toBe(false)
    expect(readName('').right).toBe(false)
  })

  it('lets only the right things into the reading room', () => {
    const good = new Set(BAG_ITEMS.filter((item) => BAG[item]))
    expect(bagMistakes(good)).toEqual({ wrong: [], missing: [] })
    expect(bagMistakes(new Set([...good, 'tea'] as const)).wrong).toEqual(['tea'])
  })
})

describe.each(Object.entries(gameText))('wording (%s)', (_, text) => {
  it('has three hints for every scene', () => {
    for (const id of SCENES) expect(text[id].hints).toHaveLength(3)
  })

  it('names three doors in every sector and one filter count per step', () => {
    expect(text.stacks.doors.map((sector) => sector.length)).toEqual([3, 3, 3])
    expect(text.flood.counts).toHaveLength(4)
  })

  it('puts the wanted shelfmark on the doors that are right', () => {
    const path = LEVELS.stacks.doors!.map(({ right }, sector) => text.stacks.doors[sector][right])
    expect(path.join(', ')).toBe(text.search.hits.trade.mark)
    expect(text.stacks.signature).toContain(path.join(', '))
    expect(text.reading.cites.full).toContain(path.join(', '))
  })

  it('fills the notebook scene by scene', () => {
    const facts = Object.fromEntries(SCENES.map((id) => [id, text[id].facts])) as Record<(typeof SCENES)[number], string[]>
    expect(factsAt(facts, 1)).toEqual([])
    expect(factsAt(facts, 7)).toHaveLength(6)
  })
})

describe('music', () => {
  it('knows its notes', () => {
    expect(midi('A4')).toBe(69)
    expect(midi('Bb4')).toBe(midi('A#4'))
    expect(hertz(81)).toBeCloseTo(880)
  })

  it.each(Object.entries(TUNES) as [string, Tune][])('%s has eight quavers in every bar and a chord for each', (_, tune) => {
    expect(tune.chords.split(' ')).toHaveLength(tune.lead.length)
    expect(tune.lead.length % tune.beat.length).toBe(0)
    for (const bar of [...tune.lead, ...tune.beat]) expect(bar.split(' ')).toHaveLength(8)
    const pitches = Array.from({ length: tune.lead.length * 8 }, (_, step) => soundsAt(tune, step)).flat().filter((s) => s.kind !== 'beat')
    for (const { note } of pitches) {
      expect(note).toBeGreaterThanOrEqual(midi('C2'))
      expect(note).toBeLessThanOrEqual(midi('C6'))
    }
  })

  it.each(Object.entries(TUNES) as [string, Tune][])('%s starts most bars on a note of the chord', (_, tune) => {
    const fits = tune.lead.filter((_, bar) => {
      const now = soundsAt(tune, bar * 8)
      const lead = now.find((s) => s.kind === 'lead')!.note as number
      const chord = soundsAt(tune, bar * 8 + 2).filter((s) => s.kind === 'chord').map((s) => (s.note as number) % 12)
      return chord.includes(lead % 12)
    })
    expect(fits.length / tune.lead.length).toBeGreaterThanOrEqual(0.7)
  })
})

describe('French spaces', () => {
  it('fixes them where French needs them and nowhere else', () => {
    expect(frenchSpaces('« Toute ? Non ! »')).toBe('«\u00a0Toute\u00a0? Non\u00a0!\u00a0»')
    expect(frenchSpaces('48 112 résultats, de 1887 à 1927')).toBe('48\u00a0112 résultats, de 1887 à 1927')
    expect(JSON.stringify(gameText.fr)).not.toMatch(/ [:;!?»]|« /)
  })
})
