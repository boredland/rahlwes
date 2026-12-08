/**
 * Writes the press kit's logo files from the same four-piece mark the header draws
 * (`src/utils/logo-shapes.ts`), so a file in the kit cannot drift from the logo on the site.
 *
 *   node scripts/build-brand-assets.mjs
 *
 * Output goes to `public/presse/` (served as is) and `brand/` (sources for the card and
 * the profile sheet, not served). Run it after changing the mark or the colours here.
 *
 * The wordmark is outlined text: Typst turns the three lines into paths using the real
 * PT Sans, so the SVG has no font dependency and can be handed to a printer.
 */
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import sharp from 'sharp'
import { PDFDocument, PDFName } from 'pdf-lib'
import { MARK_VIEWBOX, PIECES, BAR } from '../src/utils/logo-shapes.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = (...parts) => join(root, ...parts)

/**
 * The colours the header shows, not the two base colours in theme.config.ts: the page draws
 * the mark in `primary-450` and the bar in `accent-500` (oklch lightness 52% and 60%), which
 * resolve to these. The favicon uses the base colours and is a little lighter; the press kit
 * fixes the header's pair because the orange of the base colour is only 3.0:1 on white.
 * Decided with the owner on 2026-12-08.
 */
export const BRAND = {
  blue: '#5763a5',
  orange: '#d25300',
  ink: '#342c27',
  paper: '#f9f8f6',
  /** The mark on a dark ground: `--color-secondary-100`, as the header turns it in dark mode. */
  blueOnDark: '#f7d5d0',
  orangeOnDark: '#ef7b2e',
}

const [, , vw, vh] = MARK_VIEWBOX.split(' ').map(Number)

/** The mark alone, as an SVG document with its natural 40 x 45 proportions. */
export function markSvg({ main = BRAND.blue, accent = BRAND.orange } = {}) {
  const paths = PIECES.map((d, i) => `<path fill="${i === BAR ? accent : main}" d="${d}"/>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" width="${vw * 10}" height="${vh * 10}" fill-rule="evenodd">${paths}</svg>\n`
}

/**
 * Typst places the mark as a nested `<image href="data:image/svg+xml…">`. Word, PowerPoint, Google
 * Docs and some print RIPs drop or rasterise those, so the mark goes in as the four paths instead.
 * The image is 44 high for a 45-high viewBox, hence the scale.
 */
function inlineMark(svg, { main, accent }) {
  const image = svg.match(/<image\b[^>]*\/>/g)
  if (image?.length !== 1) throw new Error(`expected one nested mark image, found ${image?.length ?? 0}`)
  const at = image[0].match(/translate\(([-\d. ]+)\)/)[1]
  const height = Number(image[0].match(/height="([\d.]+)"/)[1])
  const paths = PIECES.map((d, i) => `<path fill="${i === BAR ? accent : main}" d="${d}"/>`).join('')
  return svg.replace(image[0], `<g transform="translate(${at}) scale(${height / vh})" fill-rule="evenodd">${paths}</g>`)
}

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}\n${r.stderr || r.stdout}`)
}

await mkdir(out('public/presse/logo'), { recursive: true })
await mkdir(out('brand/build'), { recursive: true })

const variants = {
  // Light ground: the header's pair.
  'rahlwes-zeichen': markSvg(),
  // One colour, for stamps, embossing and one-colour print.
  'rahlwes-zeichen-einfarbig': markSvg({ main: BRAND.ink, accent: BRAND.ink }),
  // Dark ground: reversed out, as the header does in dark mode.
  'rahlwes-zeichen-hell': markSvg({ main: BRAND.blueOnDark, accent: BRAND.orangeOnDark }),
  'rahlwes-zeichen-weiss': markSvg({ main: '#ffffff', accent: '#ffffff' }),
}
for (const [name, svg] of Object.entries(variants)) {
  await writeFile(out('public/presse/logo', `${name}.svg`), svg)
  await writeFile(out('brand/build', `${name}.svg`), svg)
}

// PNGs: transparent, at sizes that cover a slide, a web page and a small print. 2000 px wide is
// about 17 cm at 300 dpi.
const png = async (name, svg, width) =>
  writeFile(
    out('public/presse/logo', `${name}.png`),
    await sharp(Buffer.from(svg), { density: 600 }).resize({ width }).png().toBuffer(),
  )
await png('rahlwes-zeichen-2000', variants['rahlwes-zeichen'], 2000)
await png('rahlwes-zeichen-512', variants['rahlwes-zeichen'], 512)
await png('rahlwes-zeichen-hell-2000', variants['rahlwes-zeichen-hell'], 2000)
await png('rahlwes-zeichen-einfarbig-2000', variants['rahlwes-zeichen-einfarbig'], 2000)

// The full lockup (mark + three lines) comes from Typst, which outlines the PT Sans text.
// Each variant names the mark file it uses and the colour of its text.
const fonts = out('brand/fonts')
const template = await readFile(out('brand/lockup.typ'), 'utf8')
for (const [name, markFile, textColour, colours] of [
  ['rahlwes-logo', 'rahlwes-zeichen.svg', BRAND.ink, { main: BRAND.blue, accent: BRAND.orange }],
  ['rahlwes-logo-einfarbig', 'rahlwes-zeichen-einfarbig.svg', BRAND.ink, { main: BRAND.ink, accent: BRAND.ink }],
  ['rahlwes-logo-hell', 'rahlwes-zeichen-hell.svg', BRAND.paper, { main: BRAND.blueOnDark, accent: BRAND.orangeOnDark }],
]) {
  const typ = out('brand/build', `${name}.typ`)
  await writeFile(typ, `#let mark-file = "${markFile}"\n#let ink = rgb("${textColour}")\n${template}`)
  const args = ['compile', '--font-path', fonts, '--root', out('.')]
  const svgFile = out('public/presse/logo', `${name}.svg`)
  run('typst', [...args, '--format', 'svg', typ, svgFile])
  await writeFile(svgFile, inlineMark(await readFile(svgFile, 'utf8'), colours))
  run('typst', [...args, '--format', 'png', '--ppi', '600', typ, out('public/presse/logo', `${name}.png`)])
}

// The card and the profile place the lockup as an image from `brand/build/`, next to the mark files.
for (const name of ['rahlwes-logo', 'rahlwes-logo-einfarbig', 'rahlwes-logo-hell']) {
  await copyFile(out('public/presse/logo', `${name}.svg`), out('brand/build', `${name}.svg`))
}

// ---------------------------------------------------------------------------------------------
// The business card and the profile sheet, built by Typst from brand/card.typ and brand/profile.typ.
// ---------------------------------------------------------------------------------------------
await mkdir(out('public/presse/druck'), { recursive: true })
const typstArgs = ['compile', '--font-path', fonts, '--root', out('.')]

// pdf-lib is unmaintained since 2022 and used here for one thing only: Typst writes no TrimBox or
// BleedBox, and a printer's preflight reads them. They are set from the card's own measures.
const MM = 72 / 25.4
async function addPrintBoxes(file, { bleed, slug }) {  // slug is 0 for the bleed-only file
  const doc = await PDFDocument.load(await readFile(file))
  for (const page of doc.getPages()) {
    const bleedInset = slug * MM
    const trimInset = (slug + bleed) * MM
    page.node.set(PDFName.of('BleedBox'), doc.context.obj([bleedInset, bleedInset, page.getWidth() - bleedInset, page.getHeight() - bleedInset]))
    page.node.set(PDFName.of('TrimBox'), doc.context.obj([trimInset, trimInset, page.getWidth() - trimInset, page.getHeight() - trimInset]))
  }
  doc.setTitle('Visitenkarte Ann-Kathrin Rahlwes, Druckdaten 85 x 55 mm, 3 mm Beschnitt')
  doc.setAuthor('Ann-Kathrin Rahlwes')
  await writeFile(file, await doc.save())
}

// `druck` is what online printers ask for: final size plus bleed, 91 x 61 mm, nothing outside it.
// `marken` adds crop marks in a margin, for a local print shop that trims by hand.
for (const [variant, name, slug] of [['druck', 'visitenkarte-druck', 0], ['marken', 'visitenkarte-schnittmarken', 8], ['screen', 'visitenkarte', 0]]) {
  const file = out('public/presse/druck', `${name}.pdf`)
  run('typst', [...typstArgs, '--input', `variant=${variant}`, out('brand/card.typ'), file])
  if (variant !== 'screen') await addPrintBoxes(file, { bleed: 3, slug })
}

for (const lang of ['de', 'en']) {
  run('typst', [...typstArgs, '--input', `lang=${lang}`, out('brand/profile.typ'), out('public/presse/druck', `profil-${lang}.pdf`)])
}

// Previews for the press page, rendered from the same sources as the PDFs so they show what is offered.
// WebP, not PNG: the page loads them lazily and a card at 300 dpi is 1 MB as PNG.
await mkdir(out('public/presse/vorschau'), { recursive: true })
const preview = async (name, typFile, inputs, page, ppi) => {
  const tmp = out('brand/build', `${name}.png`)
  run('typst', [...typstArgs, ...inputs.flatMap((i) => ['--input', i]), '--format', 'png', '--ppi', String(ppi), '--pages', String(page), typFile, tmp])
  await writeFile(out('public/presse/vorschau', `${name}.webp`), await sharp(tmp).webp({ quality: 88 }).toBuffer())
}
await preview('visitenkarte-vorn', out('brand/card.typ'), ['variant=screen'], 1, 300)
await preview('visitenkarte-hinten', out('brand/card.typ'), ['variant=screen'], 2, 300)
await preview('profil-de', out('brand/profile.typ'), ['lang=de'], 1, 80)
await preview('profil-en', out('brand/profile.typ'), ['lang=en'], 1, 80)

// The sizes the press page prints next to each download. They are measured here, in Node, and written to
// a JSON file the component imports: the prerender runs in a Workers runtime with its own file system
// (`process.cwd()` is `/bundle` there), so the component cannot stat `public/` itself.
const sizes = {}
for (const dir of ['logo', 'druck']) {
  for (const file of await readdir(out('public/presse', dir))) {
    sizes[`/presse/${dir}/${file}`] = (await stat(out('public/presse', dir, file))).size
  }
}
await writeFile(out('src/utils/presse-groessen.json'), `${JSON.stringify(Object.fromEntries(Object.entries(sizes).sort()), null, 2)}\n`)

console.log(`wrote public/presse/{logo,druck,vorschau}/*, src/utils/presse-groessen.json (${Object.keys(sizes).length} files)`)
