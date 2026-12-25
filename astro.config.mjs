import { defineConfig, fontProviders } from 'astro/config'
import { fileURLToPath } from 'url'
import { execSync } from 'node:child_process'
import cloudflare from '@astrojs/cloudflare'
import icon from 'astro-icon'
import mdx from '@astrojs/mdx'
import react from '@astrojs/react'
import sitemap from '@astrojs/sitemap'
import keystatic from '@keystatic/astro'
import tailwindcss from '@tailwindcss/vite'
import { legacyRedirects } from './src/redirects.ts'
import { contentDates } from './src/sitemap-lastmod.ts'
import { queueConsumer } from './src/newsletter/integration.ts'

/**
 * The commit a build was made from, written into every page as <meta name="build">, so
 * `npm run live` can tell when a push is actually on the site rather than guessing from the
 * clock. Workers Builds names the commit in WORKERS_CI_COMMIT_SHA; a local build asks git.
 * Read here, in Node, because the prerender runs in workerd, which cannot run git.
 */
function buildCommit() {
  if (process.env.WORKERS_CI_COMMIT_SHA) return process.env.WORKERS_CI_COMMIT_SHA
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

const viteConfig = {
  define: {
    'import.meta.env.BUILD_COMMIT': JSON.stringify(buildCommit()),
  },
  css: {
    preprocessorOptions: {
      scss: {
        loadPaths: [fileURLToPath(new URL('./src/assets', import.meta.url))],
        logger: {
          warn: () => {},
        },
      },
    },
  },
  plugins: [tailwindcss()],
  resolve: {
    alias: {
      '@components': fileURLToPath(new URL('./src/components', import.meta.url)),
      '@layouts': fileURLToPath(new URL('./src/layouts', import.meta.url)),
      '@assets': fileURLToPath(new URL('./src/assets', import.meta.url)),
      '@content': fileURLToPath(new URL('./src/content', import.meta.url)),
      '@pages': fileURLToPath(new URL('./src/pages', import.meta.url)),
      '@utils': fileURLToPath(new URL('./src/utils', import.meta.url)),
      '@i18n': fileURLToPath(new URL('./src/i18n', import.meta.url)),
      '@newsletter': fileURLToPath(new URL('./src/newsletter', import.meta.url)),
      '@theme-config': fileURLToPath(new URL('./theme.config.ts', import.meta.url)),
    },
  },
}

const lastmod = contentDates()

export default defineConfig({
  compressHTML: true,
  site: 'https://next.rahlwes.eu',
  adapter: cloudflare({ imageService: 'compile' }),
  integrations: [
    icon(),
    mdx(),
    react(),
    keystatic(),
    sitemap({
      i18n: { defaultLocale: 'de', locales: { de: 'de-DE', en: 'en-GB', fr: 'fr-FR' } },
      // The unsubscribe page is only useful from the link in a newsletter, so no search should lead there.
      // The game is an easter egg, reached from the footer and the 404 page.
      filter: (page) =>
        !page.includes('/admin/') && !page.endsWith('/newsletter/abmelden/') && !page.endsWith('/raiders-of-the-lost-arcinsys/'),
      // Only pages whose entry carries an editorial date get one; the index pages and the home page have none.
      serialize(item) {
        const date = lastmod.get(new URL(item.url).pathname.slice(1))
        if (date) item.lastmod = date.toISOString()
        return item
      },
    }),
    // Must come after the adapter has registered, so it can wrap the worker entry.
    queueConsumer(),
  ],
  // 301s from the Squarespace URLs; see src/redirects.ts.
  redirects: legacyRedirects,
  i18n: {
    locales: ['de', 'en', 'fr'],
    defaultLocale: 'de',
    routing: { prefixDefaultLocale: false, redirectToDefaultLocale: false },
  },
  fonts: [
    {
      provider: fontProviders.google(),
      name: 'PT Sans',
      cssVariable: '--font-pt-sans',
      weights: [400, 700],
      styles: ['normal'],
      subsets: ['latin', 'latin-ext'],
      fallbacks: ['ui-sans-serif', 'system-ui', 'sans-serif'],
    },
  ],
  vite: viteConfig,
})
