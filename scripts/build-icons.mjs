/**
 * Writes the raster icons and the web manifest from the same four-piece mark the header
 * and /favicon.svg use, and redraws the logo in the share image.
 *
 *   npm run icons
 *
 * Run it after changing `logoMark` or the mark's shapes, and commit the result. It is a
 * script, not a build step: the Worker has no `sharp`, so these cannot be made at request
 * time, and a build that regenerates them would hide a stale commit instead of showing it.
 *
 * Needs `sharp` (already installed for Astro's image service) and Node 22.18 or newer, which
 * strips the TypeScript types of `src/utils/logo-shapes.ts` on import.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import sharp from 'sharp'
import { ICON_GEOMETRY, MARK_VIEWBOX, PIECES, iconSvg, shardsFor } from '../src/utils/logo-shapes.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = (...parts) => join(root, ...parts)

// theme.config.ts cannot be imported in plain Node (it pulls in a Vite alias), so read the
// three values this script needs from its text and fail loudly if they are not there.
const theme = await readFile(out('theme.config.ts'), 'utf8')
const pick = (pattern, what) => {
  const value = theme.match(pattern)?.[1]
  if (!value) throw new Error(`could not read ${what} from theme.config.ts`)
  return value
}
const variant = pick(/logoMark:\s*'(accent|plain)'/, 'logoMark')
const primary = pick(/primary:\s*'(#[0-9a-fA-F]{6})'/, 'colors.primary')
const accent = pick(/accent:\s*'(#[0-9a-fA-F]{6})'/, 'colors.accent')

const shards = shardsFor(variant, accent)
const svg = (size) => Buffer.from(iconSvg(shards, primary, size))

/** Rasterises the tile at `size` px; density is raised so curves stay sharp at small sizes. */
const tile = (size) => sharp(svg(size), { density: Math.max(72, (size / ICON_GEOMETRY.size) * 72 * 2) }).resize(size, size).png()

/**
 * A square tile with no rounded corners, for platforms that mask the icon themselves.
 * `markScale` shrinks the mark around the tile's centre. A maskable icon is cropped to a
 * circle of 80% of its width, and the mark at full size reaches 261px from the centre of
 * a 512px icon where only 205px survive (measured), so that icon passes a smaller scale.
 */
const fullBleed = (size, markScale = 1) => {
  const { inset, size: box } = ICON_GEOMETRY
  const place =
    markScale === 1
      ? `translate(${inset.x} ${inset.y})`
      : `translate(${box / 2 - 20 * markScale} ${box / 2 - 22.5 * markScale}) scale(${markScale})`
  const pieces = shards.map((s) => `<path fill="${s.iconFill}" d="${s.d}"/>`).join('')
  const markup =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${box} ${box}">` +
    `<rect width="${box}" height="${box}" fill="${primary}"/>` +
    `<g transform="${place}" fill-rule="evenodd">${pieces}</g></svg>`
  return sharp(Buffer.from(markup), { density: Math.max(72, (size / box) * 72 * 2) }).resize(size, size).png()
}

await mkdir(out('public'), { recursive: true })

// Android and the install prompt: the tile as drawn, and a "maskable" one that survives
// the launcher cropping it to a circle or squircle (the mark sits inside the safe zone).
await writeFile(out('public/icon-192.png'), await tile(192).toBuffer())
await writeFile(out('public/icon-512.png'), await tile(512).toBuffer())
await writeFile(out('public/icon-maskable-512.png'), await fullBleed(512, 0.75).toBuffer())
// iOS draws its own rounded mask, so it wants a full square without our corners.
await writeFile(out('public/apple-touch-icon.png'), await fullBleed(180).toBuffer())

// favicon.ico for crawlers and old browsers that ask for it by name: 16, 32 and 48 px
// frames in one PNG-in-ICO container.
const sizes = [16, 32, 48]
const frames = await Promise.all(sizes.map((s) => tile(s).toBuffer()))
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(frames.length, 4)
let offset = 6 + 16 * frames.length
const directory = frames.map((frame, i) => {
  const entry = Buffer.alloc(16)
  entry.writeUInt8(sizes[i], 0)
  entry.writeUInt8(sizes[i], 1)
  entry.writeUInt16LE(1, 4)
  entry.writeUInt16LE(32, 6)
  entry.writeUInt32LE(frame.length, 8)
  entry.writeUInt32LE(offset, 12)
  offset += frame.length
  return entry
})
await writeFile(out('public/favicon.ico'), Buffer.concat([header, ...directory, ...frames]))

// Share image: keep the photo, headline and orange rule, replace only the logo block.
// The source is the untouched original, so a second run starts from the same pixels
// instead of recompressing its own output; only the result goes to public/.
const OG_SOURCE = out('src/assets/brand/og-image-source.jpg')
const OG = out('public/og-image.jpg')
const og = await sharp(await readFile(OG_SOURCE)).toBuffer()
const meta = await sharp(og).metadata()
// The old lockup spans x 72-137, y 64-149 (measured); its panel is a flat #f9f8f6.
const BOX = { left: 66, top: 58, width: 76, height: 98 }
const [bgR, bgG, bgB] = [249, 248, 246]
const wipe = await sharp({ create: { width: BOX.width, height: BOX.height, channels: 3, background: { r: bgR, g: bgG, b: bgB } } }).png().toBuffer()
const markHeight = 86
const markWidth = Math.round((markHeight * 40) / 45)
const pieces = shards.map((s) => `<path fill="${s.tone === 'accent' ? accent : primary}" d="${s.d}"/>`).join('')
const mark = await sharp(
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${markWidth}" height="${markHeight}" viewBox="${MARK_VIEWBOX}" fill-rule="evenodd">${pieces}</svg>`),
  { density: 288 },
)
  .resize(markWidth, markHeight)
  .png()
  .toBuffer()
const composed = await sharp(og)
  .composite([
    { input: wipe, left: BOX.left, top: BOX.top },
    { input: mark, left: 72, top: 64 },
  ])
  .jpeg({ quality: 92, mozjpeg: true })
  .toBuffer()
await writeFile(OG, composed)

// The manifest: names, colours and the two icon sizes Android asks for.
const manifest = {
  name: 'Ann-Kathrin Rahlwes, Historikerin',
  short_name: 'Rahlwes',
  start_url: '/',
  display: 'browser',
  background_color: '#f9f8f6',
  theme_color: primary,
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}
await writeFile(out('public/site.webmanifest'), `${JSON.stringify(manifest, null, 2)}\n`)

console.log(`variant ${variant}, ${PIECES.length} pieces, share image ${meta.width}x${meta.height}`)
console.log('wrote public/{favicon.ico, apple-touch-icon.png, icon-192.png, icon-512.png, icon-maskable-512.png, site.webmanifest, og-image.jpg}')
