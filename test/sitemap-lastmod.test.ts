import { describe, expect, it } from 'vitest'
import { contentDates, pickDate } from '../src/sitemap-lastmod'

describe('sitemap lastmod', () => {
  const dates = contentDates()

  it('dates a journal entry by its publication when nobody has updated it', () => {
    expect(dates.get('journal/familienerforschen/')?.toISOString().slice(0, 10)).toBe('2023-02-28')
  })

  it('prefers the editorial update over the publication date', () => {
    const date = pickDate({ publishedAt: new Date('2023-02-28'), updatedAt: new Date('2026-01-10') })
    expect(date?.toISOString().slice(0, 10)).toBe('2026-01-10')
  })

  it('falls back to the publication date, and to nothing', () => {
    expect(pickDate({ publishedAt: new Date('2023-02-28') })?.toISOString().slice(0, 10)).toBe('2023-02-28')
    expect(pickDate({ title: 'no dates' })).toBeNull()
    expect(pickDate({ updatedAt: 'not a date' })).toBeNull()
  })

  it('maps the English locale to its prefixed path', () => {
    expect(dates.has('en/archivrecherche/')).toBe(true)
    expect(dates.has('en/journal/familienerforschen/')).toBe(true)
  })

  it('leaves a page undated when its entry has no editorial date', () => {
    // A date taken from git or from the build would make every page "changed today".
    expect(dates.has('projekte/ausstellung-und-forschung/')).toBe(false)
  })

  it('never dates anything in the future', () => {
    const now = Date.now()
    for (const [path, date] of dates) expect(date.getTime(), path).toBeLessThanOrEqual(now)
  })
})
