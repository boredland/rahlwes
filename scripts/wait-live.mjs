/**
 * Waits until the pushed commit is what the live site serves, and optionally until a page
 * shows a given text. A push only starts Cloudflare's build; the site changes about 90 seconds
 * later, or never if the build fails. Reporting "it is online" before this exits 0 is a guess.
 *
 *   npm run live                                    # home page, current commit
 *   npm run live -- /biografieforschung/ --text "75,00 Euro"
 *   npm run live -- /en/ --text "Get in touch" --origin https://rahlwes.eu
 *
 * Every page carries <meta name="build" content="<commit>"> (astro.config.mjs). The site
 * counts as up to date when that commit is HEAD or a later commit that contains it, so a
 * second push landing first does not make this wait for ever.
 *
 * Exit 0 when live, 1 on timeout or when HEAD is not pushed, 2 on wrong usage.
 */
import { execFileSync } from 'node:child_process'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const i = args.indexOf(name)
  if (i === -1) return fallback
  const value = args[i + 1]
  args.splice(i, 2)
  return value
}

const origin = option('--origin', 'https://next.rahlwes.eu').replace(/\/+$/, '')
const text = option('--text', undefined)
const timeoutSeconds = Number(option('--timeout', '420'))
const path = args[0] ?? '/'
if (!path.startsWith('/') || Number.isNaN(timeoutSeconds)) {
  console.error('usage: npm run live -- [/path/] [--text "…"] [--origin https://…] [--timeout seconds]')
  process.exit(2)
}

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim()
const head = git('rev-parse', 'HEAD')

git('fetch', '--quiet', 'origin', 'main')
try {
  git('merge-base', '--is-ancestor', head, 'origin/main')
} catch {
  console.error(`Not live: ${head.slice(0, 7)} is not on origin/main yet. Push first.`)
  process.exit(1)
}

/** True when the live commit is HEAD or comes after it. */
function contains(live) {
  if (live === head) return true
  try {
    git('merge-base', '--is-ancestor', head, live)
    return true
  } catch {
    return false
  }
}

const url = `${origin}${path}`
const started = Date.now()
let last = ''

while (Date.now() - started < timeoutSeconds * 1000) {
  try {
    // The query string keeps any edge cache from answering with the previous version.
    const response = await fetch(`${url}${url.includes('?') ? '&' : '?'}live=${Date.now()}`, {
      headers: { 'cache-control': 'no-cache' },
      redirect: 'follow',
    })
    const html = await response.text()
    const live = html.match(/<meta name="build" content="([0-9a-f]{7,40})"/)?.[1]

    if (!response.ok) {
      last = `HTTP ${response.status}`
    } else if (!live) {
      last = 'no build marker on the page (deployed before the marker existed?)'
    } else if (live !== head && !(await fetchCommit(live))) {
      last = `site serves ${live.slice(0, 7)}, which this clone does not know`
    } else if (!contains(live)) {
      last = `site still serves ${live.slice(0, 7)}, waiting for ${head.slice(0, 7)}`
    } else if (text && !html.includes(text)) {
      console.error(`Not live: ${url} is on ${live.slice(0, 7)} but does not contain "${text}".`)
      process.exit(1)
    } else {
      const seconds = Math.round((Date.now() - started) / 1000)
      console.log(`Live after ${seconds}s: ${url} serves ${live.slice(0, 7)}${text ? ` and shows "${text}"` : ''}.`)
      process.exit(0)
    }
  } catch (error) {
    last = `request failed: ${error.message}`
  }
  console.log(`… ${last}`)
  await new Promise((resolve) => setTimeout(resolve, 10_000))
}

console.error(
  `Not live after ${timeoutSeconds}s: ${last}. The Cloudflare build may have failed; check "Workers Builds: rahlwes" on the commit or run npx wrangler deployments list.`,
)
process.exit(1)

/** A later commit pushed by someone else may be missing locally; fetch once before judging. */
async function fetchCommit(sha) {
  try {
    git('cat-file', '-e', `${sha}^{commit}`)
    return true
  } catch {
    try {
      git('fetch', '--quiet', 'origin')
      git('cat-file', '-e', `${sha}^{commit}`)
      return true
    } catch {
      return false
    }
  }
}
