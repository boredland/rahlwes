/** The rules of the puzzles, without any page around them. */

export const SCENES = ['attic', 'directory', 'flood', 'search', 'stacks', 'reading', 'board'] as const
export type SceneId = (typeof SCENES)[number]

/**
 * The stamps in the book of marks. They differ in one detail each, as real factory marks do, and the
 * pot only gives a period (1906 to 1912), never a year.
 */
export const MARKS = {
  fork: { tool: 'fork', up: true, dots: 2 },
  early: { tool: 'spoon', up: true, dots: 0 },
  down: { tool: 'spoon', up: false, dots: 2 },
  single: { tool: 'spoon', up: true, dots: 2, single: true },
  right: { tool: 'spoon', up: true, dots: 2 },
  oneDot: { tool: 'spoon', up: true, dots: 1 },
} as const satisfies Record<string, Mark>
export interface Mark {
  tool: 'spoon' | 'fork'
  /** Bowls or prongs at the far end from the dots. */
  up: boolean
  dots: 0 | 1 | 2
  single?: boolean
}
export type MarkId = keyof typeof MARKS
export const MARK_IDS = Object.keys(MARKS) as MarkId[]

/** The volume of the address book that lies in the period of the mark. The later searches hang on it. */
export const YEAR = 1907

/**
 * Progress lives in the address (`#szene-4`), not in localStorage: it survives a reload, needs
 * no entry in the privacy policy, and a scene can be linked. 0 is the title page, 8 the ending.
 */
export const LAST_STEP = SCENES.length + 1

export function stepFromHash(hash: string): number {
  const step = Number(/^#szene-(\d)$/.exec(hash)?.[1] ?? 0)
  return step <= LAST_STEP ? step : 0
}

export const hashFromStep = (step: number) => (step ? `#szene-${step}` : '')

/** Facts the notebook holds on entering a step: each scene solved adds its own. */
export const factsAt = <T>(facts: Record<SceneId, T[]>, step: number): T[] =>
  SCENES.slice(0, Math.max(0, step - 1)).flatMap((id) => facts[id])

export type SearchTerm = 'pot' | 'name' | 'blue'
export type SearchOutcome = 'noDates' | 'reversed' | 'wrongYears' | 'tooWide' | 'tooMany' | 'tooManyBlue' | 'found'

/**
 * The advice of the journal article: a name, and about twenty years either side of the one
 * date you have. A little slack, because 1885 to 1930 is just as sensible as 1887 to 1927.
 */
export function search(term: SearchTerm, from: number, to: number): SearchOutcome {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1000 || to < 1000 || from > 2100 || to > 2100) return 'noDates'
  if (from > to) return 'reversed'
  if (from > YEAR || to < YEAR) return 'wrongYears'
  if (term === 'pot') return 'tooMany'
  if (term === 'blue') return 'tooManyBlue'
  return to - from > 60 ? 'tooWide' : 'found'
}

export const HITS = ['teacher', 'trade', 'noise'] as const
export const RIGHT_HIT: (typeof HITS)[number] = 'trade'

/** What may go into the reading room. Checked against the house and reading room rules of the Hessisches Landesarchiv. */
export const BAG = {
  pencil: true,
  laptop: true,
  camera: true,
  pen: false,
  tea: false,
  cream: false,
  sticky: false,
  coat: false,
} as const
export type BagItem = keyof typeof BAG
export const BAG_ITEMS = Object.keys(BAG) as BagItem[]

export const bagMistakes = (packed: ReadonlySet<BagItem>) => ({
  wrong: BAG_ITEMS.filter((item) => packed.has(item) && !BAG[item]),
  missing: BAG_ITEMS.filter((item) => !packed.has(item) && BAG[item]),
})

const plain = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/^emma\s+/, '')
    .replace(/oe/g, 'ö')
    .normalize('NFC')

const NAME = 'zuckerlöffel'

/** Which letters of the name are right, so a wrong try says where to look again. */
export function readName(answer: string): { right: boolean; letters: boolean[] } {
  const given = [...plain(answer)]
  const letters = [...NAME].map((letter, i) => given[i] === letter || (letter === 'ö' && given[i] === 'o'))
  return { right: given.length === NAME.length && letters.every(Boolean), letters }
}

export const PINS = ['pot', 'directory', 'file', 'open', 'bin'] as const
export type Pin = (typeof PINS)[number]
export const CLAIMS = { mark: 'pot', house: 'directory', cook: 'file', goethe: 'bin', attic: 'open' } as const satisfies Record<string, Pin>
export type Claim = keyof typeof CLAIMS
export const CLAIM_IDS = Object.keys(CLAIMS) as Claim[]
