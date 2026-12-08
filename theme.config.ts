import { defineThemeConfig } from './src/utils/defineThemeConfig'

/**
 * Brand-level settings only. Navigation labels and page copy are localized —
 * see src/i18n/nav.ts and the Keystatic content collections.
 */
export default defineThemeConfig({
  name: 'Ann-Kathrin Rahlwes',
  seo: {
    author: 'Ann-Kathrin Rahlwes',
  },
  colors: {
    primary: '#6673b6',
    secondary: '#6f534f',
    neutral: '#c4bab4',
    accent: '#f17018',
  },
  navigation: {
    darkmode: true,
  },
  logoMark: 'accent',
  socials: [
    { label: 'E-Mail', href: 'mailto:letstalk@rahlwes.eu', icon: 'lucide:mail' },
    { label: 'LinkedIn', href: 'https://www.linkedin.com/in/ann-kathrin-rahlwes-a7359126b/', icon: 'lucide:linkedin' },
    { label: 'Instagram', href: 'https://www.instagram.com/historahlwes/', icon: 'lucide:instagram' },
  ],
  profiles: {
    person: [
      'https://dasauge.de/-ann-kathrin-rahlwes',
      'https://www.juedischesmuseum.de/blog/autorinnen/author/ann-kathrin-rahlwes',
    ],
    business: ['https://www.linkedin.com/company/rahlwes', 'https://www.b-f-k.de/mg/rahlwes.php'],
  },
  business: {
    telephone: '+49 693 487 6377',
    streetAddress: 'Martin-Luther-Straße 34',
    postalCode: '60389',
  },
})
