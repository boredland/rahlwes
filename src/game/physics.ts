/** Movement and collision only: no drawing, no clock, no input device, so the tests can play a level. */

export const TILE = 40
export const STEP = 1 / 60
export const BODY = { w: 24, h: 56 }

const GRAVITY = 1800
const JUMP = 640
const SPRING = 900
const RUN = 210
const ACCEL = 1700
const MAX_FALL = 760
/** Grace after walking off an edge, and for a press just before landing. Without both, jumps feel ignored. */
const COYOTE = 0.15
const BUFFER = 0.18

export interface Input {
  left: boolean
  right: boolean
  jump: boolean
}

export interface Body {
  x: number
  y: number
  vx: number
  vy: number
  grounded: boolean
  coyote: number
  buffer: number
  held: boolean
}

export interface Grid {
  cols: number
  rows: number
  /** One character per tile: `#` solid, `=` one-way from above, `B` spring, anything else air. */
  tiles: string[]
}

export function createBody(x: number, y: number): Body {
  return { x, y, vx: 0, vy: 0, grounded: false, coyote: 0, buffer: 0, held: false }
}

export function tileAt(grid: Grid, col: number, row: number): string {
  if (col < 0 || col >= grid.cols) return '#'
  if (row < 0 || row >= grid.rows) return '.'
  return grid.tiles[row][col]
}

const isSolid = (tile: string) => tile === '#' || tile === 'B'

/** Advances the body by one fixed step, in place. Returns true when a spring threw it. */
export function stepBody(body: Body, input: Input, grid: Grid, boost = 1): boolean {
  const target = (Number(input.right) - Number(input.left)) * RUN * boost
  const change = ACCEL * STEP
  body.vx += Math.max(-change, Math.min(change, target - body.vx))

  if (input.jump && !body.held) body.buffer = BUFFER
  // Letting go early cuts the jump short, so a tap is a hop and a hold is a leap.
  if (!input.jump && body.held && body.vy < -JUMP * 0.45 && body.vy >= -JUMP) body.vy = -JUMP * 0.45
  body.held = input.jump

  if (body.buffer > 0 && body.coyote > 0) {
    body.vy = -JUMP
    body.buffer = 0
    body.coyote = 0
    body.grounded = false
  }
  body.buffer = Math.max(0, body.buffer - STEP)
  body.coyote = Math.max(0, body.coyote - STEP)

  body.vy = Math.min(MAX_FALL, body.vy + GRAVITY * STEP)

  body.x += body.vx * STEP
  const top = Math.floor(body.y / TILE)
  const bottom = Math.floor((body.y + BODY.h - 0.01) / TILE)
  for (let row = top; row <= bottom; row++) {
    if (body.vx > 0) {
      const col = Math.floor((body.x + BODY.w) / TILE)
      if (isSolid(tileAt(grid, col, row))) {
        body.x = col * TILE - BODY.w - 0.01
        body.vx = 0
      }
    } else if (body.vx < 0) {
      const col = Math.floor(body.x / TILE)
      if (isSolid(tileAt(grid, col, row))) {
        body.x = (col + 1) * TILE
        body.vx = 0
      }
    }
  }

  const before = body.y + BODY.h
  body.y += body.vy * STEP
  body.grounded = false
  let sprung = false
  const left = Math.floor(body.x / TILE)
  const right = Math.floor((body.x + BODY.w - 0.01) / TILE)

  if (body.vy >= 0) {
    const row = Math.floor((body.y + BODY.h) / TILE)
    for (let col = left; col <= right; col++) {
      const tile = tileAt(grid, col, row)
      const landsOnTop = tile === '=' && before <= row * TILE + 0.01
      if (!isSolid(tile) && !landsOnTop) continue
      body.y = row * TILE - BODY.h
      if (tile === 'B') {
        body.vy = -SPRING
        sprung = true
      } else if (!sprung) {
        body.vy = 0
        body.grounded = true
        body.coyote = COYOTE
      }
    }
  } else {
    const row = Math.floor(body.y / TILE)
    for (let col = left; col <= right; col++) {
      if (!isSolid(tileAt(grid, col, row))) continue
      body.y = (row + 1) * TILE
      body.vy = 0
    }
  }
  return sprung
}
