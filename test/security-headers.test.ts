import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SECURITY_HEADERS, withSecurityHeaders } from '../src/security-headers'

describe('security headers', () => {
  it('public/_headers carries exactly the headers the Worker adds', () => {
    const file = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8')
    const lines = file.split('\n').filter((line) => line.trim())

    // One rule for every path, so a page served from Assets and an answer from the Worker get the same set.
    expect(lines[0]).toBe('/*')
    const fromFile = Object.fromEntries(
      lines.slice(1).map((line) => {
        const [name, ...value] = line.trim().split(':')
        return [name, value.join(':').trim()]
      }),
    )
    expect(fromFile).toEqual(SECURITY_HEADERS)
  })

  it('adds them to a response whose headers cannot be edited', () => {
    // `Response.redirect` and a fetched response have immutable headers; editing them in place throws.
    const redirect = Response.redirect('https://example.org/', 302)
    const secured = withSecurityHeaders(redirect)

    expect(secured.status).toBe(302)
    expect(secured.headers.get('location')).toBe('https://example.org/')
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) expect(secured.headers.get(name)).toBe(value)
  })

  it('keeps the body and the headers the handler set, and does not overwrite a header it already chose', async () => {
    const response = new Response('hello', {
      status: 206,
      headers: { 'content-type': 'text/plain', 'x-frame-options': 'SAMEORIGIN' },
    })
    const secured = withSecurityHeaders(response)

    expect(secured.status).toBe(206)
    expect(await secured.text()).toBe('hello')
    expect(secured.headers.get('content-type')).toBe('text/plain')
    expect(secured.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(secured.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('passes a 101 upgrade through untouched', () => {
    const upgrade = { status: 101, headers: new Headers() } as unknown as Response
    expect(withSecurityHeaders(upgrade)).toBe(upgrade)
  })
})
