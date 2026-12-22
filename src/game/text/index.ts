import type { Locale } from '@i18n/config'
import { de, type GameText } from './de'
import { en } from './en'
import { fr } from './fr'

/**
 * French puts a space before `: ; ! ?` and inside « », and the line must not break there. Set here,
 * because in the source a no-break space looks like any other and gets lost on the next edit.
 */
export const frenchSpaces = (line: string) => line.replace(/ (?=[:;!?»])|(?<=«) |(?<=\d) (?=\d{3}(?!\d))/g, '\u00a0')

const typeset = <T>(value: T): T =>
  (typeof value === 'string'
    ? frenchSpaces(value)
    : Array.isArray(value)
      ? value.map(typeset)
      : typeof value === 'object' && value
        ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, typeset(inner)]))
        : value) as T

export const gameText = { de, en, fr: typeset(fr) } satisfies Record<Locale, GameText>
