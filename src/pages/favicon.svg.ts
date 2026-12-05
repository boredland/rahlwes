import type { APIRoute } from 'astro'
import { faviconSvg } from '../utils/logo'

/**
 * Built from the same four pieces and colours as the header logo, so switching
 * `logoMark` in theme.config.ts changes the tab icon with it; a static file in public/
 * would have to be redrawn by hand each time.
 */
export const GET: APIRoute = () => new Response(faviconSvg(), { headers: { 'content-type': 'image/svg+xml' } })
