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

const transparentShare = async (name: string) => {
  const { data, info } = await sharp(join(uploads, name)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  let clear = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) clear++
  return clear / (info.width * info.height)
}

describe('cut-out covers', () => {
  it('lists every cover that has a transparent ground', async () => {
    const missing: string[] = []
    for (const name of covers) {
      if (!/\.(png|webp)$/.test(name) || CUTOUT_COVERS[name]) continue
      if ((await transparentShare(name)) > 0.2) missing.push(name)
    }
    expect(missing, `add to CUTOUT_COVERS in src/utils/cutouts.ts: ${missing.join(', ')}`).toEqual([])
  })

  it('lists only covers that exist and are transparent', async () => {
    for (const name of Object.keys(CUTOUT_COVERS)) {
      expect(covers.has(name), `${name} is no longer a coverImage`).toBe(true)
      expect(await transparentShare(name), `${name} has no transparent ground`).toBeGreaterThan(0.2)
    }
  })
})
