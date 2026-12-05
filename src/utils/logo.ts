import themeConfig from '@theme-config'
import { ICON_GEOMETRY, iconSvg, shardsFor, type Shard } from './logo-shapes'

export { MARK_VIEWBOX, type Shard, type Tone } from './logo-shapes'

/**
 * `theme.config.ts` picks the variant: `accent` draws the crossbar in the accent colour,
 * `plain` is the one-colour mark and the fallback. Both arguments exist so a test can
 * check each variant without editing the config.
 */
export function markShards(
  variant: 'accent' | 'plain' = themeConfig.logoMark,
  accentColour: string = themeConfig.colors.accent,
): Shard[] {
  return shardsFor(variant, accentColour)
}

/** The favicon tile: a rounded square in the brand colour with the mark inset in it. */
export const ICON = {
  ...ICON_GEOMETRY,
  tile: themeConfig.colors.primary,
}

/** The favicon as an SVG document, in the brand colours and the configured variant. */
export function faviconSvg(): string {
  return iconSvg(markShards(), ICON.tile)
}
