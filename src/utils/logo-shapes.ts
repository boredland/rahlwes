/**
 * The "R" mark as four pieces, drawn with clean curves on the same 40x45 grid the traced
 * original used, so the letter keeps its proportions and the gaps between its pieces.
 *
 * Pure geometry with no imports, so the build-time icon script can load it in plain Node;
 * `logo.ts` adds the brand colours and the variant switch from `theme.config.ts`.
 */
export const MARK_VIEWBOX = '0 0 40 45'

/** Bowl, bar, right leg, left leg: the order the entrance animation staggers them in. */
export const PIECES = [
  'M20.3 0 H30.1 C32.9 0.4 34.7 2.9 34.7 6.3 C34.7 8 34.3 9.2 33.6 9.8 C33 7.3 29.6 3.3 26.6 2.5 C24.6 1.9 22.1 1.3 20.3 0.6 Z',
  'M0 11.5 H14.3 C16.2 11.5 17.2 12.6 17.2 14.2 C17.2 15.9 16.2 17 14.3 17 H0 Z',
  'M33.2 18.8 C34 18.8 34.5 19.3 34.5 20.3 V41.4 C34.5 42.5 33.6 43.2 32.7 42.8 L22.9 27.9 C22.6 27.4 22.8 27.1 23.3 26.8 C27 24.5 30.8 21.6 33.2 18.8 Z',
  'M0 28 H5 C5.6 28 6 28.3 6.4 28.8 L16.4 43.6 C16.9 44.4 16.4 45 15.6 45 H2.4 C1.3 45 0.5 44.4 0 43.2 Z',
] as const

/** Index of the crossbar, the piece that takes the accent colour in the two-colour mark. */
export const BAR = 1

export type Tone = 'main' | 'accent'

export type Shard = {
  d: string
  /** `accent` pieces take the brand's accent colour; `main` ones follow the link colour. */
  tone: Tone
}

/** Which pieces are accent-coloured: only the crossbar, and only in the two-colour variant. */
export function shardsFor(variant: 'accent' | 'plain'): Shard[] {
  return PIECES.map((d, i) => ({ d, tone: variant === 'accent' && i === BAR ? 'accent' : 'main' }))
}

/** A square just big enough for the mark (40x45) with a little air, so icons are not cropped. */
export const ICON_BOX = { size: 47 } as const

export type IconColours = Record<Tone, string>

/**
 * The mark on its own as an SVG document, in the logo's colours. Without `background` it is
 * transparent, as a tab icon should be; apple-touch and Android icons pass one because those
 * platforms fill transparency with black. `scale` shrinks the mark around the centre.
 * `darkMain` recolours the main pieces for dark browser chrome, where the brand blue is too
 * faint; only the SVG can do this, a raster icon has one fixed look.
 */
export function iconSvg(
  shards: Shard[],
  colours: IconColours,
  {
    size = ICON_BOX.size,
    background = null,
    scale = 1,
    darkMain = null,
  }: { size?: number; background?: string | null; scale?: number; darkMain?: string | null } = {},
): string {
  const box = ICON_BOX.size
  const ground = background ? `<rect width="${box}" height="${box}" fill="${background}"/>` : ''
  const dark = darkMain ? `<style>@media (prefers-color-scheme:dark){.main{fill:${darkMain}}}</style>` : ''
  const pieces = shards.map((shard) => `<path class="${shard.tone}" fill="${colours[shard.tone]}" d="${shard.d}"/>`).join('')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${box} ${box}">` +
    dark +
    ground +
    `<g transform="translate(${box / 2 - 20 * scale} ${box / 2 - 22.5 * scale}) scale(${scale})" fill-rule="evenodd">${pieces}</g>` +
    `</svg>\n`
  )
}
