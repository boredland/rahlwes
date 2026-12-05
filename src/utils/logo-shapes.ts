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
  /** Fill on the favicon's coloured tile, where every `main` piece is white. */
  iconFill: string
}

/** Which pieces are accent-coloured and which fill each takes on the icon tile. */
export function shardsFor(variant: 'accent' | 'plain', accentColour: string): Shard[] {
  return PIECES.map((d, i) => {
    const tone: Tone = variant === 'accent' && i === BAR ? 'accent' : 'main'
    return { d, tone, iconFill: tone === 'accent' ? accentColour : '#fff' }
  })
}

/** The icon tile: a rounded square in the brand colour with the mark inset in it. */
export const ICON_GEOMETRY = { size: 57, radius: 10, inset: { x: 8.5, y: 6 } } as const

/** The tile as an SVG document; every icon, the favicon and the share image start from it. */
export function iconSvg(shards: Shard[], tileColour: string, size: number = ICON_GEOMETRY.size): string {
  const { size: box, radius, inset } = ICON_GEOMETRY
  const pieces = shards.map((shard) => `<path fill="${shard.iconFill}" d="${shard.d}"/>`).join('')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${box} ${box}">` +
    `<rect width="${box}" height="${box}" rx="${radius}" fill="${tileColour}"/>` +
    `<g transform="translate(${inset.x} ${inset.y})" fill-rule="evenodd">${pieces}</g>` +
    `</svg>\n`
  )
}
