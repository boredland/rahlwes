import type { APIRoute } from 'astro'
import { defaultLocale, isPublished } from '@i18n/config'
import { journalFeed } from '../../../journal-feed-route'

export const prerender = false

/** German has no prefix, and French is not published: both answer 404 here, like their pages. */
export const GET: APIRoute = ({ params, site }) =>
  isPublished(params.locale) && params.locale !== defaultLocale
    ? journalFeed(params.locale, site)
    : new Response('Not found', { status: 404 })
