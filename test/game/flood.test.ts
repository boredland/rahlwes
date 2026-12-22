import { expect, it } from 'vitest'
import { LEVELS } from '../../src/game/levels'
import { createSim } from '../../src/game/sim'
import { playThrough } from './play'

it('the flood can be beaten without being hit once', () => {
  const end = playThrough(createSim(LEVELS.flood), [
    (sim) => sim.filters[0],
    (sim) => sim.spot === 1,
    (sim) => sim.filters[1],
    (sim) => sim.spot === 2,
    (sim) => sim.filters[2],
    (sim) => sim.done,
  ])
  expect(end?.done).toBe(true)
}, 120_000)
