export type SocialItem = {
  label: string
  href: string
  icon: string
}

/**
 * Brand settings that are the same in every language. Anything a reader sees as text
 * — the tagline, the description, the page titles — is translated and lives in
 * `src/i18n/ui.ts` instead, so there is exactly one place it can go stale.
 */
export type ThemeConfig = {
  name: string
  seo: {
    author: string
  }
  colors: {
    primary: string
    secondary: string
    neutral: string
    accent: string
  }
  navigation: {
    darkmode: boolean
  }
  /**
   * `accent` draws the bar of the "R" in the accent colour; `plain` is the one-colour
   * mark, kept as the fallback. Header logo, favicon and its animation all follow this.
   */
  logoMark: 'accent' | 'plain'
  socials: SocialItem[]
  /** Profiles that identify her to search engines via `sameAs` but get no footer icon. */
  profiles: {
    person: string[]
    /** Pages that describe the business, not the individual; kept off the Person node. */
    business: string[]
  }
  /** Published in the Impressum; repeated in structured data so third-party listings match the site. */
  business: {
    telephone: string
    streetAddress: string
    postalCode: string
  }
}

export function defineThemeConfig(config: ThemeConfig): ThemeConfig {
  return config
}
