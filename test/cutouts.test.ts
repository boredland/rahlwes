import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { CUTOUT_COVERS } from '../src/utils/cutouts'

const root = join(__dirname, '..')
const uploads = join(root, 'src/assets/uploads')

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))

const covers = new Set<string>()
for (const file of walk(join(root, 'src/content')).filter((f) => /\.mdx?$/.test(f))) {
  const head = readFileSync(file, 'utf8').split('---')[1] ?? ''
  const m = head.match(/coverImage:\s*["']?\/uploads\/([^\s"']+)/)
  if (m) covers.add(m[1])
}

/**
 * What a `contain` frame would leave empty around the picture, measured on the outer band: the
 * share that is transparent and the share that is white. A photo scores about 0 on both.
 */
const emptyBorder = async (name: string) => {
  const { data, info } = await sharp(join(uploads, name)).resize({ width: 200, fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const { width: w, height: h } = info
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.06))
  let clear = 0
  let white = 0
  let n = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= band && x < w - band && y >= band && y < h - band) continue
      n++
      const i = (y * w + x) * 4
      if (data[i + 3] < 250) clear++
      else if (data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240) white++
    }
  }
  return { clear: clear / n, white: white / n }
}

const groundOf = async (name: string) => {
  const { clear, white } = await emptyBorder(name)
  if (clear > 0.85) return 'clear'
  if (white > 0.85) return 'white'
  return undefined
}

describe('cut-out covers', () => {
  it('lists every cover that has no ground of its own', async () => {
    const missing: string[] = []
    for (const name of covers) {
      if (CUTOUT_COVERS[name]) continue
      const ground = await groundOf(name)
      if (ground) missing.push(`${name} (${ground})`)
    }
    expect(missing, `add to CUTOUT_COVERS in src/utils/cutouts.ts: ${missing.join(', ')}`).toEqual([])
  })

  it('lists each cover with the ground it really has', async () => {
    for (const [name, ground] of Object.entries(CUTOUT_COVERS)) {
      expect(covers.has(name), `${name} is no longer a coverImage`).toBe(true)
      expect(await groundOf(name), `${name} is listed as ${ground}`).toBe(ground)
    }
  })
})
