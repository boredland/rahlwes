import type { Body, Input } from '../../src/game/physics'
import { stepSim, type Sim, type SimEvent } from '../../src/game/sim'

const FRAMES = 6
const MOVES: Input[] = [-1, 0, 1].flatMap((dir) => [false, true].map((jump) => ({ left: dir < 0, right: dir > 0, jump })))
const LOST = new Set<SimEvent['type']>(['drowned', 'fell', 'rolled', 'doorWrong'])

/** Coarser than a pixel on purpose: a few thousand states per stretch are enough to find a way. */
const key = (b: Body) =>
  ((((Math.round(b.x / 16) * 64 + Math.round(b.y / 16)) * 5 + Math.round(b.vx / 140) + 2) * 32 + Math.round(b.vy / 200) + 12) * 4 +
    Number(b.grounded) * 2 +
    Number(b.held))

const fork = (sim: Sim): Sim => ({
  ...sim,
  body: { ...sim.body },
  filters: [...sim.filters],
  foes: sim.foes.map((foe) => ({ ...foe })),
  taken: new Set(sim.taken),
  ball: sim.ball && { ...sim.ball },
})

/** Plays on under the full rules, opponents, water and ball included, until something happens. */
function playUntil(sim: Sim, reached: (sim: Sim) => boolean): Sim | undefined {
  let front = [fork(sim)]
  const seen = new Set<number>()
  for (let turn = 0; front.length && turn < 400; turn++) {
    const next: Sim[] = []
    for (const state of front) {
      for (const input of MOVES) {
        const copy = fork(state)
        let lost = false
        for (let i = 0; i < FRAMES && !lost; i++) {
          stepSim(copy, input)
          if (reached(copy)) return copy
          lost = copy.events.some((e) => LOST.has(e.type)) || copy.hurt > 0
        }
        const id = key(copy.body)
        if (lost || seen.has(id)) continue
        seen.add(id)
        next.push(copy)
      }
    }
    front = next
  }
  return undefined
}

/** Plays through the milestones in order; undefined when one of them cannot be reached unhurt. */
export const playThrough = (sim: Sim, milestones: ((sim: Sim) => boolean)[]) =>
  milestones.reduce<Sim | undefined>((now, reached) => now && playUntil(now, reached), sim)
