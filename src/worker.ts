import astro from '@astrojs/cloudflare/entrypoints/server'
import type { Campaign, Subscriber } from './newsletter/db'
import {
  listUnsubscribeHeaders,
  withUnsubscribeFooter,
  NEWSLETTER_SENDER,
  NEWSLETTER_SENDER_NAME,
} from './newsletter/email'
import { publishedLocale } from './i18n/config'
import { isToken } from './newsletter/tokens'
import { reconcileBounces } from './newsletter/suppressions'
import { withSecurityHeaders } from './security-headers'
import { legacyFeedLocale, LEGACY_FEED_PATHS } from './journal-feed'

/** What `/api/admin/newsletter/dispatch` puts on the queue, one message per recipient. */
export type SendMessage = {
  campaignId: number
  subscriberId: number
}

/**
 * The address itself is the problem, so the subscriber is marked bounced and never
 * mailed again. Cloudflare suppresses hard-bounced addresses account-wide and
 * rejects further sends to them with E_RECIPIENT_SUPPRESSED.
 */
const BOUNCE_ERRORS: Record<string, true> = {
  E_RECIPIENT_SUPPRESSED: true,
  E_RECIPIENT_NOT_ALLOWED: true,
}

/**
 * Validation failures never succeed on a retry, so a redelivery only burns quota
 * and delays the rest of the batch. Transient codes are the ones worth retrying.
 * See the Email Sending error table.
 */
const PERMANENT_ERRORS: Record<string, true> = {
  E_VALIDATION_ERROR: true,
  E_FIELD_MISSING: true,
  E_SENDER_NOT_VERIFIED: true,
  E_RECIPIENT_NOT_ALLOWED: true,
  E_RECIPIENT_SUPPRESSED: true,
  E_SENDER_DOMAIN_NOT_AVAILABLE: true,
  E_CONTENT_TOO_LARGE: true,
  E_HEADER_NOT_ALLOWED: true,
  E_HEADER_USE_API_FIELD: true,
  E_HEADER_VALUE_INVALID: true,
  E_HEADER_VALUE_TOO_LONG: true,
  E_HEADER_NAME_INVALID: true,
  E_HEADERS_TOO_LARGE: true,
  E_HEADERS_TOO_MANY: true,
}

async function deliver(message: SendMessage, env: Env, cachedCampaign?: Campaign): Promise<void> {
  const db = env.NEWSLETTER_DB

  // Claim the row first. Queues redeliver on failure and may deliver twice on
  // success, so this UPDATE is what stops a subscriber being mailed twice: it only
  // matches while the send is still pending.
  const claim = await db
    .prepare("UPDATE campaign_sends SET status = 'sending', updated_at = datetime('now') WHERE campaign_id = ? AND subscriber_id = ? AND status IN ('pending', 'failed')")
    .bind(message.campaignId, message.subscriberId)
    .run()

  if (!claim.meta.changes) return

  const [campaign, subscriber] = await Promise.all([
    cachedCampaign ?? db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(message.campaignId).first<Campaign>(),
    db.prepare('SELECT * FROM subscribers WHERE id = ?').bind(message.subscriberId).first<Subscriber>(),
  ])

  // An unsubscribe between dispatch and delivery removes the row; that is a
  // successful outcome, not a failure to retry.
  if (!campaign || !subscriber) {
    await db
      .prepare("UPDATE campaign_sends SET status = 'skipped', updated_at = datetime('now') WHERE campaign_id = ? AND subscriber_id = ?")
      .bind(message.campaignId, message.subscriberId)
      .run()
    return
  }

  const locale = publishedLocale(subscriber.locale)
  const body = withUnsubscribeFooter(
    { html: campaign.html, text: campaign.text },
    locale,
    subscriber.unsubscribe_token,
  )

  try {
    await env.NEWSLETTER_EMAIL.send({
      to: subscriber.email,
      from: { email: NEWSLETTER_SENDER, name: NEWSLETTER_SENDER_NAME },
      subject: campaign.subject,
      html: body.html,
      text: body.text,
      headers: listUnsubscribeHeaders(subscriber.unsubscribe_token),
    })
  } catch (error) {
    const code = (error as { code?: string }).code ?? ''
    const permanent = PERMANENT_ERRORS[code] === true

    await db
      .prepare("UPDATE campaign_sends SET status = ?, error = ?, updated_at = datetime('now') WHERE campaign_id = ? AND subscriber_id = ?")
      .bind(permanent ? 'permanent-failure' : 'failed', `${code} ${(error as Error).message ?? ''}`.trim(), message.campaignId, message.subscriberId)
      .run()

    // A rejected address stays rejected, so record it here rather than waiting for
    // the next suppression-list reconciliation to notice.
    if (BOUNCE_ERRORS[code] === true) {
      await db
        .prepare("UPDATE subscribers SET bounced_at = datetime('now'), bounce_reason = ? WHERE id = ? AND bounced_at IS NULL")
        .bind(code, subscriber.id)
        .run()
    }

    if (permanent) {
      console.error('newsletter send rejected', subscriber.email, code)
      return
    }
    throw error
  }

  await db
    .prepare("UPDATE campaign_sends SET status = 'sent', error = NULL, updated_at = datetime('now') WHERE campaign_id = ? AND subscriber_id = ?")
    .bind(message.campaignId, message.subscriberId)
    .run()
}

/**
 * RFC 8058 requires the unsubscribe POST to be honoured without confirmation, and mail
 * clients send it cross-origin with no Origin the framework will accept. Astro's CSRF
 * check rejects exactly that shape, so the one-click case is served here, ahead of it.
 *
 * Only a valid token in the query string does anything, and the token is unguessable,
 * so a forged request can do no more than its holder could. Browser forms carry the
 * token in the body instead and go through Astro like any other form post.
 */
const ONE_CLICK_UNSUBSCRIBE: Record<string, string> = {
  '/api/newsletter/unsubscribe': 'DELETE FROM subscribers WHERE unsubscribe_token = ?',
  '/api/cfps/unsubscribe': 'DELETE FROM cfp_subscribers WHERE unsubscribe_token = ?',
}

async function handleOneClickUnsubscribe(request: Request, env: Env): Promise<Response | null> {
  if (request.method !== 'POST') return null

  const url = new URL(request.url)
  const statement = ONE_CLICK_UNSUBSCRIBE[url.pathname]
  if (!statement) return null

  const token = url.searchParams.get('token')
  if (!isToken(token)) return null

  await env.NEWSLETTER_DB.prepare(statement).bind(token).run()
  return new Response('Unsubscribed', { status: 200 })
}

/**
 * Browsers need `206` with `Content-Range` to seek in a video and Safari refuses to play
 * one without it, which the static asset layer does not provide. R2's range support does
 * the work; the objects are immutable per key, so they are cached for a year.
 */
async function serveMedia(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url)
  if (!url.pathname.startsWith('/media/')) return null
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 })

  let key: string
  try {
    key = decodeURIComponent(url.pathname.slice('/media/'.length))
  } catch {
    return new Response('Bad request', { status: 400 })
  }

  let object: R2Object | R2ObjectBody | null
  try {
    object = await env.MEDIA.get(key, { range: request.headers, onlyIf: request.headers })
  } catch (error) {
    if (!request.headers.has('range')) throw error
    // R2 throws when the range starts past the end of the object. The 416 must carry
    // the object size in Content-Range, which only head() can supply, and a throw for
    // any other reason has no object to describe.
    const meta = await env.MEDIA.head(key)
    if (!meta) throw error
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${meta.size}` } })
  }
  if (!object) return new Response('Not found', { status: 404 })

  const headers = new Headers()
  object.writeHttpMetadata(headers)
  headers.set('etag', object.httpEtag)
  headers.set('accept-ranges', 'bytes')
  headers.set('cache-control', 'public, max-age=31536000, immutable')

  if (!('body' in object)) {
    // A body-less object means a precondition did not hold, and R2 does not say which.
    // Only a conditional GET (If-None-Match, If-Modified-Since) is answered 304; a failed
    // If-Match or If-Unmodified-Since is 412.
    const conditionalGet = request.headers.has('if-none-match') || request.headers.has('if-modified-since')
    return new Response(null, { status: conditionalGet ? 304 : 412, headers })
  }

  const range = object.range
  // R2 reports a range it could not honour (for example `bytes=5-2`) as the whole object,
  // which must be a plain 200, not a 206 covering everything.
  if (request.headers.has('range') && range && 'offset' in range) {
    const offset = range.offset ?? 0
    const length = range.length ?? object.size - offset
    if (length < object.size) {
      headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${object.size}`)
      headers.set('content-length', String(length))
      return new Response(request.method === 'HEAD' ? null : object.body, { status: 206, headers })
    }
  }

  headers.set('content-length', String(object.size))
  return new Response(request.method === 'HEAD' ? null : object.body, { status: 200, headers })
}

/**
 * Cloudflare answers `/` with a 302 to `/de` for browsers that prefer German; that rule
 * lives in the zone's dashboard, outside this repo. German has no prefix, so redirecting
 * `/de` back to `/` loops for exactly those visitors. The prefix is served in place
 * instead: the same page, whose canonical stays the unprefixed URL.
 *
 * Once that dashboard rule is deleted, answer `/de` and `/de/*` with a redirect to the
 * unprefixed path instead, so `/de` stops being a second URL for every page. Ship it as
 * a 302 first: browsers keep a 301 without cache headers indefinitely, so a wrong one
 * cannot be undone by a deploy.
 */
function withoutGermanPrefix(request: Request): Request {
  if (request.method !== 'GET' && request.method !== 'HEAD') return request

  const url = new URL(request.url)
  if (url.pathname !== '/de' && !url.pathname.startsWith('/de/')) return request

  url.pathname = url.pathname.slice('/de'.length) || '/'
  return new Request(url, request)
}

/**
 * Squarespace published the journal feed at `/journal?format=rss` (and the English one at
 * `/journal-en?format=rss`), and that is the address existing subscribers poll. It is answered in
 * place with the new feed rather than redirected, so a reader that does not follow redirects keeps
 * working. The paths reach the Worker only through `run_worker_first`; any other request for them
 * goes back to Workers Assets, which redirects as it would have without the Worker.
 */
async function serveLegacyFeed(request: Request, env: Env, context: ExecutionContext): Promise<Response | null> {
  const url = new URL(request.url)
  if (!LEGACY_FEED_PATHS[url.pathname]) return null
  if (request.method !== 'GET' && request.method !== 'HEAD') return env.ASSETS.fetch(request)

  const locale = legacyFeedLocale(url)
  if (!locale) return env.ASSETS.fetch(request)

  const feed = new URL(locale === 'de' ? '/journal/rss.xml' : `/${locale}/journal/rss.xml`, url)
  return astro.fetch(new Request(feed, request), env, context)
}

export default {
  async fetch(original: Request, env: Env, context: ExecutionContext): Promise<Response> {
    const request = withoutGermanPrefix(original)
    const handled =
      (await handleOneClickUnsubscribe(request, env)) ??
      (await serveMedia(request, env)) ??
      (await serveLegacyFeed(request, env, context))
    return withSecurityHeaders(handled ?? (await astro.fetch(request, env, context)))
  },

  /**
   * Daily bounce reconciliation. Hard bounces surface on the account suppression
   * list hours after the send, so this is what keeps dead addresses out of the
   * next dispatch; there is no webhook to subscribe to.
   */
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    try {
      const { checked, flagged } = await reconcileBounces(env)
      console.log('bounce reconciliation', { checked, flagged })
    } catch (error) {
      console.error('bounce reconciliation failed', error)
    }
  },

  async queue(batch: MessageBatch<SendMessage>, env: Env): Promise<void> {
    // A batch is one campaign's recipients, and the campaign row carries the whole
    // rendered body. Reading it once per batch instead of once per subscriber saves
    // (batch size - 1) reads of the largest row in the database on every batch.
    const campaigns = new Map<number, Campaign | null>()

    for (const message of batch.messages) {
      try {
        const id = message.body.campaignId
        if (!campaigns.has(id)) {
          campaigns.set(
            id,
            await env.NEWSLETTER_DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first<Campaign>(),
          )
        }

        // A missing campaign still goes through deliver(), which marks the send skipped.
        await deliver(message.body, env, campaigns.get(id) ?? undefined)
        message.ack()
      } catch (error) {
        console.error('newsletter delivery failed, retrying', message.body, error)
        message.retry()
      }
    }
  },
} satisfies ExportedHandler<Env, SendMessage>
