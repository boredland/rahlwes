import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'

/**
 * `lastmod` for the sitemap, taken from the dates the editors keep in each entry's
 * frontmatter: `updatedAt`, else `publishedAt`. An entry with neither gets no `lastmod`.
 *
 * Not from `git log`: the build clones shallowly, so every file would carry the build
 * date, and a sitemap where every page changed today teaches a crawler to ignore the
 * field. Even with full history the date of the last commit says when someone fixed a
 * caption or a layout, not when the text last changed, and for pages imported from
 * Squarespace it is the import date. A missing `lastmod` is true; a wrong one is not.
 */
const root = new URL('./content/', import.meta.url)

/** `journal/de/familienerforschen` and `pages/en/fuer-museen` map to their public path. */
const pathFor = (collection: string, locale: string, slug: string) => {
  const section = collection === 'journal' ? 'journal/' : collection === 'projects' ? 'projekte/' : ''
  return `${locale === 'de' ? '' : `${locale}/`}${section}${slug}/`
}

const asDate = (value: unknown): Date | null => {
  const date = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? date : null
}

/** The editorial update wins over the publication; an entry with neither has no date. */
export const pickDate = (data: Record<string, unknown>): Date | null => asDate(data.updatedAt) ?? asDate(data.publishedAt)

/** Public path without a leading slash (`journal/familienerforschen/`, `en/fuer-museen/`) to its date. */
export function contentDates(): Map<string, Date> {
  const dates = new Map<string, Date>()
  for (const collection of ['journal', 'projects', 'pages']) {
    for (const locale of readdirSync(new URL(`${collection}/`, root))) {
      const dir = new URL(`${collection}/${locale}/`, root)
      for (const file of readdirSync(dir).filter((name) => name.endsWith('.mdx'))) {
        const source = readFileSync(join(dir.pathname, file), 'utf8')
        const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1]
        if (!frontmatter) continue
        const data = parse(frontmatter) as Record<string, unknown>
        if (data.draft === true) continue
        const date = pickDate(data)
        if (date) dates.set(pathFor(collection, locale, file.replace(/\.mdx$/, '')), date)
      }
    }
  }
  return dates
}
