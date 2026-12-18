import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LEGACY_FEED_PATHS, LEGACY_GUIDS, legacyFeedLocale, renderFeed, type FeedItem } from '../src/journal-feed'

const item = (over: Partial<FeedItem> = {}): FeedItem => ({
  id: 'de/neu',
  title: 'Neu',
  description: 'Text',
  link: 'https://rahlwes.eu/journal/neu/',
  publishedAt: new Date('2026-01-10'),
  ...over,
})

const feed = (items: FeedItem[]) =>
  renderFeed({
    title: 'Journal - Let’s talk about history!',
    description: 'Beiträge',
    link: 'https://rahlwes.eu/journal/',
    self: 'https://rahlwes.eu/journal/rss.xml',
    language: 'de-DE',
    author: 'Ann-Kathrin Rahlwes',
    items,
  })

describe('journal feed', () => {
  it('keeps the Squarespace guid of an article that was in the old feed', () => {
    const xml = feed([item({ id: 'de/familienerforschen', link: 'https://rahlwes.eu/journal/familienerforschen/' })])
    expect(xml).toContain(
      '<guid isPermaLink="false">60073c829c24b70ab402ab13:622b549e36abb4388f96d79b:622b549e36abb4388f96d79c</guid>',
    )
  })

  it('gives a new article its URL as guid', () => {
    expect(feed([item()])).toContain('<guid isPermaLink="true">https://rahlwes.eu/journal/neu/</guid>')
  })

  it('only names guids for articles that exist', () => {
    for (const id of Object.keys(LEGACY_GUIDS)) {
      expect(existsSync(new URL(`../src/content/journal/${id}.mdx`, import.meta.url)), id).toBe(true)
    }
  })

  it('escapes markup in titles and descriptions', () => {
    const xml = feed([item({ title: 'A & B <c>', description: 'x\n  "y"' })])
    expect(xml).toContain('<title>A &amp; B &lt;c&gt;</title>')
    expect(xml).toContain('<description>x &quot;y&quot;</description>')
  })

  it('lists the newest first and dates the channel by its newest entry, not the build', () => {
    const xml = feed([
      item({ id: 'de/alt', title: 'Alt', publishedAt: new Date('2023-02-28') }),
      item({ id: 'de/neu', title: 'Neu', publishedAt: new Date('2025-05-07'), updatedAt: new Date('2026-01-10') }),
    ])
    expect(xml.indexOf('<title>Neu</title>')).toBeLessThan(xml.indexOf('<title>Alt</title>'))
    expect(xml).toContain('<lastBuildDate>Sat, 10 Jan 2026 00:00:00 GMT</lastBuildDate>')
    expect(xml).toContain('<pubDate>Wed, 07 May 2025 00:00:00 GMT</pubDate>')
  })

  it('declares every prefix it uses and closes what it opens', () => {
    const xml = feed([item()])
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml).toContain('xmlns:atom="http://www.w3.org/2005/Atom"')
    expect(xml).toContain('xmlns:dc="http://purl.org/dc/elements/1.1/"')
    for (const tag of ['rss', 'channel', 'item', 'title', 'link', 'guid', 'description']) {
      const opened = xml.match(new RegExp(`<${tag}[ >]`, 'g'))?.length ?? 0
      expect(xml.match(new RegExp(`</${tag}>`, 'g'))?.length ?? 0, tag).toBe(opened)
    }
  })

  it('omits an empty description rather than sending an empty element', () => {
    expect(feed([item({ description: '' })])).not.toContain('<description></description>')
  })
})

describe('legacy feed addresses', () => {
  it('answers the Squarespace feed URLs, and only with ?format=rss', () => {
    expect(legacyFeedLocale(new URL('https://rahlwes.eu/journal?format=rss'))).toBe('de')
    expect(legacyFeedLocale(new URL('https://rahlwes.eu/journal-en?format=rss'))).toBe('en')
    expect(legacyFeedLocale(new URL('https://rahlwes.eu/journal'))).toBeNull()
    expect(legacyFeedLocale(new URL('https://rahlwes.eu/journal?format=json'))).toBeNull()
    expect(legacyFeedLocale(new URL('https://rahlwes.eu/journal/familienerforschen?format=rss'))).toBeNull()
  })

  it('routes exactly those paths to the Worker first', () => {
    // Without run_worker_first, Workers Assets redirects /journal before the Worker sees the query.
    const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')
    const list = config.match(/"run_worker_first":\s*(\[[^\]]*\])/)?.[1]
    expect(list && JSON.parse(list)).toEqual(Object.keys(LEGACY_FEED_PATHS))
  })
})
