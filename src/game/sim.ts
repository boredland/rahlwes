import { BODY, STEP, TILE, createBody, stepBody, tileAt, type Body, type Input } from './physics'
import type { Entity, Level } from './levels'

/** Everything that happens in a jump level except what it looks like. */

export type SimEvent =
  | { type: 'clip' | 'stomp' | 'smash' | 'bump' | 'spring' | 'checkpoint' | 'tea'; x: number; y: number }
  | { type: 'filter' | 'doorRight'; index: number }
  | { type: 'doorWrong' | 'drowned' | 'fell' | 'rolled' | 'locked' | 'done' }

export interface Foe {
  kind: 'card' | 'stamp'
  x: number
  y: number
  dir: number
  floor: number
  time: number
  alive: boolean
}

export interface Sim {
  level: Level
  body: Body
  facing: number
  time: number
  /** Index into `spots`: where a fall leads back to. */
  spot: number
  spots: Entity[]
  filters: boolean[]
  water: number
  foes: Foe[]
  taken: Set<Entity>
  clips: number
  power: number
  hurt: number
  ball: { x: number; wait: number } | null
  done: boolean
  lockedFor: number
  /** Failures since the last checkpoint. Each one slows the water and the ball, see `mercy`. */
  tries: number
  events: SimEvent[]
}

const TEA_SECONDS = 6
const FOE = { card: { w: 30, h: 32 }, stamp: { w: 34, h: 40 } }
export const BALL_RADIUS = 58
const CHASE_FROM = 3

const placeAt = (e: Entity) => ({ x: e.col * TILE + (TILE - BODY.w) / 2, y: (e.row + 1) * TILE - BODY.h })

function spawnFoes(level: Level): Foe[] {
  return level.entities
    .filter((e) => e.kind === 'card' || e.kind === 'stamp')
    .map((e) => {
      const kind = e.kind as Foe['kind']
      const floor = (e.row + 1) * TILE - FOE[kind].h
      return { kind, x: e.col * TILE, y: floor, dir: -1, floor, time: e.col * 0.37, alive: true }
    })
}

export function createSim(level: Level): Sim {
  const spots = level.entities.filter((e) => e.kind === 'start' || e.kind === 'checkpoint')
  const { x, y } = placeAt(spots[0])
  return {
    level,
    body: createBody(x, y),
    facing: 1,
    time: 0,
    spot: 0,
    spots,
    filters: [false, false, false],
    water: level.flood?.[0].from ?? Infinity,
    foes: spawnFoes(level),
    taken: new Set(),
    clips: 0,
    power: 0,
    hurt: 0,
    ball: null,
    done: false,
    lockedFor: 0,
    tries: 0,
    events: [],
  }
}

/** 1 on the first try, then a fifth less each time, down to 0.4. Nobody is told; it just gets kinder. */
const mercy = (sim: Sim) => Math.max(0.4, 1 - sim.tries * 0.2)

const phase = (sim: Sim) => sim.filters.filter(Boolean).length

function release(sim: Sim) {
  const { ball } = sim.level
  sim.ball = ball && sim.spot >= CHASE_FROM ? { x: sim.spots[sim.spot].col * TILE - 200, wait: ball.delay } : null
}

function goTo(sim: Sim, spot: number) {
  sim.spot = spot
  const { x, y } = placeAt(sim.spots[spot])
  sim.body = createBody(x, y)
  sim.facing = 1
  sim.hurt = 0
  sim.power = 0
  sim.foes = spawnFoes(sim.level)
  // Tea comes back with the opponents, or the second try would be harder than the first.
  for (const e of sim.taken) if (e.kind === 'tea') sim.taken.delete(e)
  if (sim.level.flood) sim.water = sim.level.flood[phase(sim)].from
  release(sim)
}

const overlaps = (b: Body, x: number, y: number, w: number, h: number) =>
  b.x < x + w && b.x + BODY.w > x && b.y < y + h && b.y + BODY.h > y

function moveFoes(sim: Sim) {
  for (const foe of sim.foes) {
    if (!foe.alive) continue
    foe.time += STEP
    if (foe.kind === 'stamp') {
      const beat = foe.time % 2.3
      foe.y = foe.floor - (beat < 0.6 ? Math.sin((beat / 0.6) * Math.PI) * 62 : 0)
      continue
    }
    const { w, h } = FOE.card
    const x = foe.x + foe.dir * 34 * STEP
    const edge = Math.floor((foe.dir > 0 ? x + w : x) / TILE)
    const row = Math.floor((foe.floor + h - 1) / TILE)
    if (tileAt(sim.level.grid, edge, row) !== '.' || tileAt(sim.level.grid, edge, row + 1) === '.') foe.dir *= -1
    else foe.x = x
  }
}

function meetFoes(sim: Sim, input: Input) {
  const { body } = sim
  for (const foe of sim.foes) {
    if (!foe.alive) continue
    const { w, h } = FOE[foe.kind]
    // Drawn a little larger than it hits: a near miss should look like one and be one.
    if (!overlaps(body, foe.x + 5, foe.y + 3, w - 10, h - 3)) continue
    const at = { x: foe.x + w / 2, y: foe.y }
    if (sim.power > 0) {
      foe.alive = false
      sim.events.push({ type: 'smash', ...at })
    } else if (body.vy > 0 && body.y + BODY.h - foe.y < 30) {
      foe.alive = false
      body.vy = input.jump ? -600 : -420
      sim.events.push({ type: 'stomp', ...at })
    } else if (sim.hurt <= 0) {
      body.vx = body.x + BODY.w / 2 < foe.x + w / 2 ? -170 : 170
      body.vy = -240
      sim.hurt = 1.4
      sim.clips = Math.max(0, sim.clips - 3)
      sim.events.push({ type: 'bump', ...at })
    }
  }
}

function touch(sim: Sim, e: Entity): boolean {
  const at = { x: (e.col + 0.5) * TILE, y: (e.row + 0.5) * TILE }
  switch (e.kind) {
    case 'clip':
      sim.taken.add(e)
      sim.clips++
      sim.events.push({ type: 'clip', ...at })
      return false
    case 'tea':
      sim.taken.add(e)
      sim.power = TEA_SECONDS
      sim.events.push({ type: 'tea', ...at })
      return false
    case 'filter':
      sim.taken.add(e)
      sim.filters[e.index] = true
      if (sim.level.flood) sim.water = Math.max(sim.water, sim.level.flood[phase(sim)].from)
      sim.events.push({ type: 'filter', index: e.index })
      return false
    case 'checkpoint': {
      const spot = sim.spots.indexOf(e)
      if (spot <= sim.spot) return false
      sim.spot = spot
      sim.tries = 0
      sim.events.push({ type: 'checkpoint', ...at })
      return false
    }
    case 'door': {
      const sector = sim.spot
      if (sim.level.doors?.[sector].right === e.index) {
        sim.tries = 0
        goTo(sim, sector + 1)
        sim.events.push({ type: 'doorRight', index: sector })
      } else {
        goTo(sim, sector)
        sim.events.push({ type: 'doorWrong' })
      }
      return true
    }
    case 'goal':
      if (sim.level.flood && sim.filters.includes(false)) {
        if (sim.lockedFor <= 0) sim.events.push({ type: 'locked' })
        sim.lockedFor = 2
        return false
      }
      sim.done = true
      sim.events.push({ type: 'done' })
      return true
    default:
      return false
  }
}

function lose(sim: Sim, type: 'drowned' | 'fell' | 'rolled') {
  sim.tries++
  goTo(sim, sim.spot)
  sim.events.push({ type })
}

/** One step of 1/60 s. Read `sim.events` afterwards; they are replaced on the next step. */
export function stepSim(sim: Sim, input: Input) {
  sim.events = []
  if (sim.done) return
  sim.time += STEP
  sim.power = Math.max(0, sim.power - STEP)
  sim.hurt = Math.max(0, sim.hurt - STEP)
  sim.lockedFor = Math.max(0, sim.lockedFor - STEP)

  // For a moment after a bump the player only flies, or holding the key cancels the push.
  const steer = sim.hurt > 1.1 ? { left: false, right: false, jump: false } : input
  if (stepBody(sim.body, steer, sim.level.grid, sim.power > 0 ? 1.3 : 1)) {
    sim.events.push({ type: 'spring', x: sim.body.x + BODY.w / 2, y: sim.body.y + BODY.h })
  }
  if (steer.left !== steer.right) sim.facing = steer.right ? 1 : -1

  moveFoes(sim)
  meetFoes(sim, input)

  const { body, level } = sim
  for (const e of level.entities) {
    if (!overlaps(body, e.col * TILE + 4, e.row * TILE + 4, TILE - 8, TILE - 8) || sim.taken.has(e)) continue
    if (touch(sim, e)) return
  }

  if (level.flood) {
    const { to, rate } = level.flood[phase(sim)]
    if (sim.water > to) sim.water = Math.max(to, sim.water - rate * mercy(sim) * STEP)
    if (body.y + BODY.h > sim.water + 14) return lose(sim, 'drowned')
  }
  if (body.y > level.grid.rows * TILE) return lose(sim, 'fell')

  if (sim.ball && level.ball) {
    if (sim.ball.wait > 0) sim.ball.wait -= STEP
    else {
      // It catches up when far behind, so a good player still sees it, but never when close.
      sim.ball.x += (body.x - sim.ball.x > 420 ? level.ball.chase : level.ball.speed) * mercy(sim) * STEP
      if (body.x < sim.ball.x + BALL_RADIUS - 12) return lose(sim, 'rolled')
    }
  }
}
