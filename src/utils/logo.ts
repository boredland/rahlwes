import themeConfig from '@theme-config'

/**
 * The "R" mark as four pieces, drawn with clean curves on the same 40x45 grid the traced
 * original used, so the letter keeps its proportions and the gaps between its pieces.
 * One definition feeds the header logo, the favicon and the favicon animation, so the
 * three cannot show different marks.
 */
export const MARK_VIEWBOX = '0 0 40 45'

/** Bowl, bar, right leg, left leg: the order the entrance animation staggers them in. */
const PIECES = [
  'M20.3 0 H30.1 C32.9 0.4 34.7 2.9 34.7 6.3 C34.7 8 34.3 9.2 33.6 9.8 C33 7.3 29.6 3.3 26.6 2.5 C24.6 1.9 22.1 1.3 20.3 0.6 Z',
  'M0 11.5 H14.3 C16.2 11.5 17.2 12.6 17.2 14.2 C17.2 15.9 16.2 17 14.3 17 H0 Z',
  'M33.2 18.8 C34 18.8 34.5 19.3 34.5 20.3 V41.4 C34.5 42.5 33.6 43.2 32.7 42.8 L22.9 27.9 C22.6 27.4 22.8 27.1 23.3 26.8 C27 24.5 30.8 21.6 33.2 18.8 Z',
  'M0 28 H5 C5.6 28 6 28.3 6.4 28.8 L16.4 43.6 C16.9 44.4 16.4 45 15.6 45 H2.4 C1.3 45 0.5 44.4 0 43.2 Z',
] as const

/** Index of the crossbar, the piece that takes the accent colour in the two-colour mark. */
const BAR = 1

export type Tone = 'main' | 'accent'

export type Shard = {
  d: string
  /** `accent` pieces take the brand's accent colour; `main` ones follow the link colour. */
  tone: Tone
  /** Fill on the favicon's coloured tile, where every `main` piece is white. */
  iconFill: string
}

/**
 * `theme.config.ts` picks the variant: `accent` draws the crossbar in the accent colour,
 * `plain` is the one-colour mark and the fallback. Both arguments exist so a test can
 * check each variant without editing the config.
 */
export function markShards(
  variant: 'accent' | 'plain' = themeConfig.logoMark,
  accentColour: string = themeConfig.colors.accent,
): Shard[] {
  return PIECES.map((d, i) => {
    const tone: Tone = variant === 'accent' && i === BAR ? 'accent' : 'main'
    return { d, tone, iconFill: tone === 'accent' ? accentColour : '#fff' }
  })
}

/** The favicon tile: a rounded square in the brand colour with the mark inset in it. */
export const ICON = {
  size: 57,
  radius: 10,
  inset: { x: 8.5, y: 6 },
  tile: themeConfig.colors.primary,
}
