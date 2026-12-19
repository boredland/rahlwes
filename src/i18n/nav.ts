import { localizePath, type Locale } from './config'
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

export function getNavItems(locale: Locale) {
  const t = useTranslations(locale)
  return routes.map(({ key, path }) => ({
    label: t(key),
    href: localizePath(path, locale),
  }))
}
