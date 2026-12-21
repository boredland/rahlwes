import { describe, expect, it } from 'vitest'
import { locales } from '../src/i18n/config'
import { contactHref } from '../src/i18n/nav'
import { ui } from '../src/i18n/ui'

describe('enquiry links', () => {
  it('stay on a page that carries the form', () => {
    for (const locale of locales) expect(contactHref(locale, true)).toBe('#kontakt')
  })

  it('lead to a home page that exists where the page has no form', () => {
    expect(contactHref('de', false)).toBe('/#kontakt')
    expect(contactHref('en', false)).toBe('/en/#kontakt')
    // French is translated but not routed, so /fr/ would be a 404.
    expect(contactHref('fr', false)).toBe('/#kontakt')
  })

  // The footer cuts the call out of the description and links it; reworded in only one place it would
  // stand there twice.
  it.each(locales)('%s: the description ends in the words the footer links', (locale) => {
    expect(ui[locale]['site.description'].endsWith(` ${ui[locale]['footer.enquire']}`)).toBe(true)
  })
})
