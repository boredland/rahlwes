import type { Grid } from './physics'

/**
 * Both jump levels as character maps, one character per tile.
 *
 *   #  shelf (solid)       =  board (one-way)      B  ink pad (spring)
 *   P  start               C  checkpoint           G  goal
 *   c  paper clip          T  tea                  1 2 3  search filter
 *   K  walking index card  S  hopping stamp        x y z  door
 *
 * A level is written as segments side by side, because a map 100 characters wide cannot be
 * read or edited. `test/game.test.ts` plays the maps with the real physics, so a gap that is
 * too wide fails there and not in front of a visitor.
 *
 * They find what is impossible, not what is unfair. Leave at least five tiles between a crate
 * and a gap: with one tile, whoever jumped off the crate landed in it.
 * Steps are one tile high. Two are possible (a jump clears 2.8) but felt too hard to visitors.
 */

export type EntityKind = 'start' | 'checkpoint' | 'goal' | 'clip' | 'tea' | 'filter' | 'card' | 'stamp' | 'door'

export interface Entity {
  kind: EntityKind
  col: number
  row: number
  /** Which filter (0 to 2) or which door of its sector (0 to 2). */
  index: number
}

export interface Level {
  id: 'flood' | 'stacks'
  grid: Grid
  entities: Entity[]
  /** Flood level only: where the water starts and stops, by the number of filters found. */
  flood?: { from: number; to: number; rate: number }[]
  /** Stacks level only: the right door of each sector, and where the chase begins. */
  doors?: { right: number }[]
  ball?: { speed: number; chase: number; delay: number }
}

const KINDS: Record<string, [EntityKind, number]> = {
  P: ['start', 0],
  C: ['checkpoint', 0],
  G: ['goal', 0],
  c: ['clip', 0],
  T: ['tea', 0],
  '1': ['filter', 0],
  '2': ['filter', 1],
  '3': ['filter', 2],
  K: ['card', 0],
  S: ['stamp', 0],
  x: ['door', 0],
  y: ['door', 1],
  z: ['door', 2],
}

export function parse(segments: string[][]): { grid: Grid; entities: Entity[] } {
  const rows = segments[0].length
  for (const [i, segment] of segments.entries()) {
    if (segment.length !== rows || segment.some((row) => row.length !== segment[0].length)) {
      throw new Error(`Level segment ${i} is not a ${rows}-row rectangle.`)
    }
  }
  const lines = Array.from({ length: rows }, (_, row) => segments.map((segment) => segment[row]).join(''))
  const entities: Entity[] = []
  const tiles = lines.map((line, row) =>
    [...line]
      .map((char, col) => {
        const found = KINDS[char]
        if (!found) return char
        entities.push({ kind: found[0], index: found[1], col, row })
        return '.'
      })
      .join(''),
  )
  // Left to right, so "the next checkpoint" is simply the next one in the list.
  entities.sort((a, b) => a.col - b.col)
  return { grid: { cols: lines[0].length, rows, tiles }, entities }
}

const flood = parse([
  [
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '...........c.c......',
    '.P....c.c.====.K....',
    '#################.##',
    '#################.##',
  ],
  [
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '..............1.....',
    '.........cc..===....',
    '..cc.....===....==..',
    '..###.==..........==',
    '#####.######.#######',
    '#####.######.#######',
  ],
  [
    '......................',
    '......................',
    '......................',
    '......................',
    '......................',
    '......................',
    '......................',
    '.............T.cc.....',
    '......C........==.S...',
    '.....######.##########',
    '..===######.##########',
    '==...######.##########',
    '###########.##########',
    '###########.##########',
  ],
  [
    '......................',
    '......................',
    '......................',
    '......cc..............',
    '.......2..............',
    '.....====.............',
    '.........##..c........',
    '.........##.===.......',
    '......K..##.....==K...',
    '##B###################',
    '######################',
    '######################',
    '######################',
    '######################',
  ],
  [
    '......................',
    '......................',
    '......................',
    '......................',
    '......................',
    '...............3......',
    '..........cc..===.....',
    '.C........===...K.==..',
    '####.====.############',
    '####......############',
    '####......############',
    '####......############',
    '####......############',
    '####......############',
  ],
  [
    '..............',
    '..............',
    '..............',
    '..............',
    '..............',
    '..............',
    '....cc........',
    '....==....G...',
    '####.#########',
    '####.#########',
    '####.#########',
    '####.#########',
    '####.#########',
    '####.#########',
  ],
])

const stacks = parse([
  [
    '........................#',
    '........................#',
    '........................#',
    '............c...y.......#',
    '...............===......#',
    '........c..===......z...#',
    '.......===.........===..#',
    '.P.===.......K...==....x#',
    '#########.###############',
    '#########.###############',
  ],
  [
    '........................#',
    '........................#',
    '........................#',
    '...............x........#',
    '..............===.......#',
    '..........===.......y...#',
    '......===.......c..===..#',
    '.C.==.......S....==....z#',
    '#######.########.########',
    '#######.########.########',
  ],
  [
    '........................#',
    '........................#',
    '........................#',
    '...........c......z.....#',
    '..........===....===....#',
    '.............==......x..#',
    '........T......==...===.#',
    '.C...........K....==...y#',
    '#####B#######.###########',
    '#############.###########',
  ],
  [
    '..............................',
    '..............................',
    '..............................',
    '..............................',
    '..............................',
    '..............................',
    '.....c.............cc.........',
    '.C..###........C..====...K....',
    '#############.################',
    '#############.################',
  ],
  [
    '..............................',
    '..............................',
    '..............................',
    '..............................',
    '...........cc.................',
    '..........====................',
    '......c.............c.........',
    '.C...===......C....###....G...',
    '#########.####################',
    '#########.####################',
  ],
])

export const LEVELS: Record<Level['id'], Level> = {
  flood: {
    id: 'flood',
    ...flood,
    flood: [
      { from: 580, to: 470, rate: 4 },
      { from: 560, to: 350, rate: 6 },
      { from: 440, to: 310, rate: 4 },
      { from: 420, to: 400, rate: 2 },
    ],
  },
  stacks: {
    id: 'stacks',
    ...stacks,
    doors: [{ right: 1 }, { right: 1 }, { right: 2 }],
    ball: { speed: 95, chase: 150, delay: 2.4 },
  },
}
