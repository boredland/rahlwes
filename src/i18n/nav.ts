import { localizePath, publishedLocale, type Locale } from './config'
import { useTranslations, type UIKey } from './ui'

type NavRoute = { key: UIKey; path: string }

/**
 * Paths are locale-agnostic; `localizePath` adds the prefix for non-default locales. The trailing
 * slash is the URL the pages are served at: without it every click took a 307 first.
 */
const routes: NavRoute[] = [
  { key: 'nav.about', path: '/ueber-mich/' },
  { key: 'nav.museums', path: '/fuer-museen/' },
  { key: 'nav.archive', path: '/archivrecherche/' },
  { key: 'nav.biography', path: '/biografieforschung/' },
  { key: 'nav.projects', path: '/projekte/' },
  { key: 'nav.journal', path: '/journal/' },
]

/**
 * Where an "enquire" button leads: the form on the page itself, or the one on the home page where there
 * is none (legal pages, newsletter, 404). `publishedLocale` keeps a held-back language off a home page that is not routed.
 */
export function contactHref(locale: Locale, onThisPage: boolean): string {
  return onThisPage ? '#kontakt' : `${localizePath('/', publishedLocale(locale))}#kontakt`
}

export function getNavItems(locale: Locale) {
  const t = useTranslations(locale)
  return routes.map(({ key, path }) => ({
    label: t(key),
    href: localizePath(path, locale),
  }))
}
