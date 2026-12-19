import themeConfig from '@theme-config'
import { htmlLang, localizePath, type Locale } from './config'
import { useTranslations } from './ui'

/** Stable @id so every page's JSON-LD references the same Person node. */
export const personId = 'https://rahlwes.eu/#person'
const siteId = 'https://rahlwes.eu/#website'
const serviceId = 'https://rahlwes.eu/#service'

export function personSchema(locale: Locale, site: URL | undefined) {
  const t = useTranslations(locale)
  return {
    '@type': 'Person',
    '@id': personId,
    name: themeConfig.name,
    jobTitle: t('site.tagline'),
    description: t('site.description'),
    url: new URL(localizePath('/', locale), site).href,
    email: 'letstalk@rahlwes.eu',
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'Frankfurt am Main',
      addressCountry: 'DE',
    },
    knowsLanguage: ['de', 'en', 'fr'],
    sameAs: [
      ...themeConfig.socials.map((social) => social.href).filter((href) => href.startsWith('http')),
      ...themeConfig.profiles.person,
    ],
    knowsAbout: [
      'Geschichtswissenschaft',
      'Provenienzforschung',
      'Objektgeschichte',
      'Biografieforschung',
      'Familienforschung',
      'Ausstellungskonzeption',
      'Digitale Kulturvermittlung',
    ],
  }
}

/**
 * The business behind the Person node. Search engines and LLM answers match "who does
 * archival research in Frankfurt" against a service with an explicit area and type, which
 * a bare Person cannot express.
 */
export function serviceSchema(locale: Locale, site: URL | undefined) {
  const t = useTranslations(locale)
  return {
    '@type': 'ProfessionalService',
    '@id': serviceId,
    name: t('site.serviceName'),
    description: t('site.description'),
    url: new URL(localizePath('/', locale), site).href,
    email: 'letstalk@rahlwes.eu',
    telephone: themeConfig.business.telephone,
    founder: { '@id': personId },
    sameAs: themeConfig.profiles.business,
    address: {
      '@type': 'PostalAddress',
      streetAddress: themeConfig.business.streetAddress,
      postalCode: themeConfig.business.postalCode,
      addressLocality: 'Frankfurt am Main',
      addressRegion: 'Hessen',
      addressCountry: 'DE',
    },
    areaServed: [
      { '@type': 'City', name: 'Frankfurt am Main' },
      { '@type': 'AdministrativeArea', name: 'Rhein-Main' },
      { '@type': 'AdministrativeArea', name: 'Hessen' },
    ],
    serviceType: [
      'Archivrecherche',
      'Biografieforschung',
      'Familienforschung',
      'Provenienzforschung',
      'Handschriftentranskription',
      'Ausstellungskonzeption',
      'Faktencheck und wissenschaftliche Beratung',
      'Pädagogisches Material',
      'Digitale Kulturvermittlung',
    ],
    image: new URL('/og-image.jpg', site).href,
    // A raster file: Google's logo guidelines ask for a format it can crop to a square, and
    // an SVG that is generated per request is the one they are least likely to accept.
    logo: new URL('/icon-512.png', site).href,
    // The fee is published on both service pages; stating it here lets answer engines quote it.
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: t('site.serviceName'),
      itemListElement: (
        [
          ['service.archive', '/archivrecherche/'],
          ['service.biography', '/biografieforschung/'],
        ] as const
      ).map(([nameKey, path]) => ({
        '@type': 'Offer',
        itemOffered: {
          '@type': 'Service',
          name: t(nameKey),
          url: new URL(localizePath(path, locale), site).href,
          provider: { '@id': serviceId },
        },
        priceSpecification: {
          '@type': 'UnitPriceSpecification',
          price: '75.00',
          priceCurrency: 'EUR',
          unitCode: 'HUR',
          valueAddedTaxIncluded: false,
        },
      })),
    },
  }
}

export function websiteSchema(locale: Locale, site: URL | undefined) {
  const t = useTranslations(locale)
  return {
    '@type': 'WebSite',
    '@id': siteId,
    name: themeConfig.name,
    description: t('site.description'),
    url: new URL(localizePath('/', locale), site).href,
    inLanguage: htmlLang[locale],
    publisher: { '@id': personId },
  }
}

type ArticleInput = {
  /** `BlogPosting` for journal entries, `WebPage` for static pages and projects. */
  kind?: 'BlogPosting' | 'WebPage'
  title: string
  description: string
  url: string
  image?: string | null
  published?: Date
  modified?: Date
  locale: Locale
}

export function articleSchema({ kind = 'BlogPosting', title, description, url, image, published, modified, locale }: ArticleInput) {
  return {
    '@type': kind,
    headline: title,
    description,
    url,
    inLanguage: htmlLang[locale],
    ...(image ? { image } : {}),
    ...(published ? { datePublished: published.toISOString() } : {}),
    ...(modified ? { dateModified: modified.toISOString() } : {}),
    author: { '@id': personId },
    publisher: { '@id': serviceId },
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
  }
}

/** Breadcrumbs give search results a readable path instead of a bare URL. */
export function breadcrumbSchema(trail: { name: string; url: string }[]) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  }
}

/**
 * Marks up a FAQ the page already shows. Google no longer renders FAQ rich results for
 * sites like this one; the value is a machine-readable question/answer pairing for AI
 * answers, so it must be generated from the visible text, never written separately.
 */
export function faqSchema(items: { question: string; answer: string }[]) {
  return {
    '@type': 'FAQPage',
    mainEntity: items.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  }
}
