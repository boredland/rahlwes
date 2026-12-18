import type { APIRoute } from 'astro'
import { defaultLocale } from '@i18n/config'
import { journalFeed } from '../../journal-feed-route'

export const prerender = false

export const GET: APIRoute = ({ site }) => journalFeed(defaultLocale, site)
