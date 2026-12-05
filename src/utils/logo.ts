import themeConfig from '@theme-config'
import { iconSvg, shardsFor, type Shard } from './logo-shapes'

export { MARK_VIEWBOX, type Shard, type Tone } from './logo-shapes'

/**
 * `theme.config.ts` picks the variant: `accent` draws the crossbar in the accent colour,
 * `plain` is the one-colour mark and the fallback. The argument exists so a test can
 * check each variant without editing the config.
 */
export function markShards(variant: 'accent' | 'plain' = themeConfig.logoMark): Shard[] {
  return shardsFor(variant)
}

/**
 * What the header mark turns into on a dark page: `--color-secondary-100` in `_root.scss`,
 * resolved to sRGB because an SVG favicon cannot use the page's custom properties.
 */
const DARK_MAIN = '#f7d5d0'

/** The favicon as an SVG document: the mark in the brand colours, as in the header. */
export function faviconSvg(): string {
  return iconSvg(markShards(), { main: themeConfig.colors.primary, accent: themeConfig.colors.accent }, { darkMain: DARK_MAIN })
}
