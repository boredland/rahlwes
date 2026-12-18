import themeConfig from '@theme-config'
import { htmlLang, localizePath, type Locale } from '@i18n/config'
import { getJournal, splitId } from '@i18n/content'
import { useTranslations } from '@i18n/ui'
import { FEED_CONTENT_TYPE, renderFeed } from './journal-feed'

/**
 * Rendered by the Worker on request, not prerendered: Workers Assets serves a static `.xml` as
 * `application/xml`, and feed readers and browsers recognise a feed by `application/rss+xml`.
 */
export async function journalFeed(locale: Locale, site: URL | undefined): Promise<Response> {
  const t = useTranslations(locale)
  const url = (path: string) => new URL(localizePath(path, locale), site).href
  const posts = await getJournal(locale)

  const xml = renderFeed({
    title: `${t('journal.title')} - ${t('journal.heroTitle')}`,
    description: t('journal.description'),
    link: url('/journal/'),
    self: url('/journal/rss.xml'),
    language: htmlLang[locale],
    author: themeConfig.seo.author,
    items: posts.map((post) => ({
      id: post.id,
      title: post.data.title,
      description: post.data.excerpt || post.data.seo.description || '',
      link: url(`/journal/${splitId(post.id).slug}/`),
      publishedAt: post.data.publishedAt,
      updatedAt: post.data.updatedAt,
    })),
  })

  return new Response(xml, {
    headers: { 'content-type': FEED_CONTENT_TYPE, 'cache-control': 'public, max-age=3600' },
  })
}
