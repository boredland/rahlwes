import { expect, it } from 'vitest'
import { LEVELS } from '../../src/game/levels'
import { createSim } from '../../src/game/sim'
import { playThrough } from './play'

it('the stacks can be beaten without being hit once, with the right door in every sector', () => {
  const end = playThrough(createSim(LEVELS.stacks), [
    (sim) => sim.spot === 1,
    (sim) => sim.spot === 2,
    (sim) => sim.spot === 3,
    (sim) => sim.spot === 4,
    (sim) => sim.done,
  ])
  expect(end?.done).toBe(true)
}, 120_000)
