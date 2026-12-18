/**
 * The journal as RSS 2.0. Kept free of `astro:content` so the tests can render it in plain Node;
 * `journal-feed-route.ts` feeds it the collection.
 *
 * Written by hand rather than with `@astrojs/rss`: that package makes every guid the item's link
 * with `isPermaLink="true"`, and the items carried over from Squarespace need their old opaque
 * guids, see `LEGACY_GUIDS`.
 */

export type FeedItem = {
  /** `<locale>/<slug>`, as in the content collection. */
  id: string
  title: string
  description: string
  link: string
  publishedAt: Date
  updatedAt?: Date
}

export type Feed = {
  title: string
  description: string
  /** The journal index this feed belongs to. */
  link: string
  /** The feed's own clean address, for `atom:link rel="self"`. */
  self: string
  /** BCP-47, as in `htmlLang`. */
  language: string
  author: string
  items: FeedItem[]
}

/**
 * The guids Squarespace gave these articles in `/journal?format=rss` and `/journal-en?format=rss`,
 * copied from the live feeds on 2026-12-18. Feed readers recognise an item they have shown by its
 * guid, so keeping them means a subscriber of the old feed does not get the six articles again as
 * new. A new article has no entry here and gets its URL as guid.
 */
export const LEGACY_GUIDS: Record<string, string> = {
  'de/google-arts-and-culture': '60073c829c24b70ab402ab13:622b549e36abb4388f96d79b:681bc31a809e4f3d655f3dcd',
  'de/schwieriges-erbe': '60073c829c24b70ab402ab13:622b549e36abb4388f96d79b:65ca0698c6452e603c2b3050',
  'de/gab-es-zwangsarbeit-whrend-des-nationalsozialismus-in-frankfurt':
    '60073c829c24b70ab402ab13:622b549e36abb4388f96d79b:65ce8e67d6a80559b47a8050',
  'de/digitale-spiele': '60073c829c24b70ab402ab13:622b549e36abb4388f96d79b:6460a3702cc5f408a4ed2490',
  'de/orteerforschen': '60073c829c24b70ab402ab13:622b549e36abb4388f96d79b:63f8a17366f7825acabcc83c',
  'de/familienerforschen': '60073c829c24b70ab402ab13:622b549e36abb4388f96d79b:622b549e36abb4388f96d79c',
  'en/orteerforschen': '60073c829c24b70ab402ab13:6415911cc73de722f56723f5:6455439542e14c6c663a2204',
}

/**
 * The Squarespace feed addresses, answered by the Worker; the value is the journal's locale. Both
 * paths are also in `run_worker_first` in `wrangler.jsonc`, or Workers Assets would answer them
 * with its trailing-slash redirect and the `/journal-en` redirect before the Worker sees the query.
 */
export const LEGACY_FEED_PATHS: Record<string, 'de' | 'en'> = {
  '/journal': 'de',
  '/journal-en': 'en',
}

export const FEED_CONTENT_TYPE = 'application/rss+xml; charset=utf-8'

const escapeXml = (text: string) =>
  text.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c] as string)

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

const element = (name: string, text: string, attributes = '') => `<${name}${attributes}>${escapeXml(text)}</${name}>`

export function renderFeed(feed: Feed): string {
  const items = [...feed.items].sort((a, b) => b.publishedAt.valueOf() - a.publishedAt.valueOf())

  // The newest date any entry carries, not the build time: a feed whose date moves on every
  // deploy tells readers something changed when nothing did.
  const dates = items.flatMap((item) => (item.updatedAt ? [item.publishedAt, item.updatedAt] : [item.publishedAt]))
  const lastBuild = dates.length ? new Date(Math.max(...dates.map((date) => date.valueOf()))) : undefined

  const renderItem = (item: FeedItem) => {
    const legacy = LEGACY_GUIDS[item.id]
    return [
      '<item>',
      element('title', item.title),
      element('link', item.link),
      legacy ? element('guid', legacy, ' isPermaLink="false"') : element('guid', item.link, ' isPermaLink="true"'),
      element('pubDate', item.publishedAt.toUTCString()),
      element('dc:creator', feed.author),
      item.description ? element('description', oneLine(item.description)) : '',
      '</item>',
    ].join('')
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    '<channel>',
    element('title', feed.title),
    element('link', feed.link),
    element('description', feed.description),
    element('language', feed.language),
    lastBuild ? element('lastBuildDate', lastBuild.toUTCString()) : '',
    `<atom:link href="${escapeXml(feed.self)}" rel="self" type="application/rss+xml"/>`,
    ...items.map(renderItem),
    '</channel>',
    '</rss>',
    '',
  ].join('\n')
}

/**
 * The Squarespace feed address this request asks for, as the locale of its journal, or null.
 * Squarespace served a collection's feed at the collection's path with `?format=rss`.
 */
export function legacyFeedLocale(url: URL): 'de' | 'en' | null {
  if (url.searchParams.get('format') !== 'rss') return null
  return LEGACY_FEED_PATHS[url.pathname] ?? null
}
