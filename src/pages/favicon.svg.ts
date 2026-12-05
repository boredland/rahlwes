import type { APIRoute } from 'astro'
import { ICON, markShards } from '../utils/logo'

/**
 * Built from the same four pieces and colours as the header logo, so switching
 * `logoMark` in theme.config.ts changes the tab icon with it; a static file in public/
 * would have to be redrawn by hand each time.
 */
export const GET: APIRoute = () => {
  const pieces = markShards()
    .map((shard) => `<path fill="${shard.iconFill}" d="${shard.d}"/>`)
    .join('')

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ICON.size} ${ICON.size}">` +
    `<rect width="${ICON.size}" height="${ICON.size}" rx="${ICON.radius}" fill="${ICON.tile}"/>` +
    `<g transform="translate(${ICON.inset.x} ${ICON.inset.y})" fill-rule="evenodd">${pieces}</g>` +
    `</svg>\n`

  return new Response(svg, { headers: { 'content-type': 'image/svg+xml' } })
}
