import type { APIRoute } from 'astro'
import { getCollection, type CollectionEntry } from 'astro:content'
import themeConfig from '@theme-config'
import { defaultLocale, localizePath, publishedLocales, type Locale } from '@i18n/config'
import { splitId } from '@i18n/content'
import { useTranslations } from '@i18n/ui'

/**
 * A plain-text map of the site for language models, in the llms.txt layout: a title, a
 * one-paragraph summary, then sections of links with a line each. It is generated from the
 * same content as the pages, so a new entry shows up without anyone editing a list, and it
 * names only published locales, so it never points at a page that 404s.
 *
 * Measured across the audits behind openaeo it was cited in about 0.2% of answers, so it
 * is cheap upkeep and not a ranking lever. It is not a place for claims the pages do not make.
 */
export const prerender = true

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

type Entry = CollectionEntry<'pages'> | CollectionEntry<'projects'> | CollectionEntry<'journal'>

const summary = (entry: Entry) =>
  oneLine(entry.data.seo.description || ('excerpt' in entry.data ? entry.data.excerpt : '') || ('intro' in entry.data ? entry.data.intro : ''))

/** The pages that sell a service come first; the rest go under "Info". */
const serviceSlugs = ['archivrecherche', 'biografieforschung', 'familienforschung', 'fuer-museen']

/** Legal texts carry no description of their own and nothing an answer would quote. */
const legalSlugs = ['impressum', 'datenschutz']

export const GET: APIRoute = async ({ site }) => {
  const [pages, projects, journal] = await Promise.all([getCollection('pages'), getCollection('projects'), getCollection('journal')])
  const inLocale = <T extends Entry>(entries: T[], locale: Locale) => entries.filter((entry) => splitId(entry.id).locale === locale)
  const byTitle = <T extends Entry>(entries: T[]) => [...entries].sort((a, b) => a.data.title.localeCompare(b.data.title))

  const out: string[] = []
  for (const locale of publishedLocales) {
    const t = useTranslations(locale)
    const line = (entry: Entry, section: string) => {
      const text = summary(entry)
      const href = new URL(localizePath(`/${section}${splitId(entry.id).slug}/`, locale), site).href
      return `- [${entry.data.title}](${href})${text ? `: ${text}` : ''}`
    }

    out.push(`# ${locale === defaultLocale ? themeConfig.name : t('site.serviceName')}`, '', `> ${t('site.description')}`, '')

    const own = byTitle(inLocale(pages, locale)).filter((entry) => !legalSlugs.includes(splitId(entry.id).slug))
    const services = own.filter((entry) => serviceSlugs.includes(splitId(entry.id).slug))
    const sections: [string, string[]][] = [
      [t('nav.services'), services.map((entry) => line(entry, ''))],
      [t('nav.projects'), byTitle(inLocale(projects, locale)).map((entry) => line(entry, 'projekte/'))],
      [
        t('nav.journal'),
        inLocale(journal, locale)
          .filter((entry) => !entry.data.draft)
          .sort((a, b) => b.data.publishedAt.valueOf() - a.data.publishedAt.valueOf())
          .map((entry) => line(entry, 'journal/')),
      ],
      ['Info', own.filter((entry) => !services.includes(entry)).map((entry) => line(entry, ''))],
    ]
    for (const [name, lines] of sections) if (lines.length) out.push(`## ${name}`, '', ...lines, '')
  }

  return new Response(out.join('\n'), { headers: { 'content-type': 'text/plain; charset=utf-8' } })
}
