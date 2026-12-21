import type { Locale } from '@i18n/config'
import { de, type GameText } from './de'
import { en } from './en'
import { fr } from './fr'

export const gameText = { de, en, fr } satisfies Record<Locale, GameText>
