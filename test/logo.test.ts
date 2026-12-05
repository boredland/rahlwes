import { describe, expect, it, vi } from 'vitest'
import { markShards } from '../src/utils/logo'

// `@theme-config` is an alias the Astro build resolves; the plain test runner has none, so
// the module is stubbed with the values the logo reads. Vitest hoists `vi.mock` above the
// imports, which is why the static import of `logo` above still sees the stub.
vi.mock('@theme-config', () => ({
  default: { logoMark: 'accent', colors: { accent: '#f17018', primary: '#6673b6' } },
}))

describe('markShards', () => {
  it('colours only the crossbar in the accent variant, so the letter stays readable as an R', () => {
    const shards = markShards('accent', '#f17018')
    expect(shards.map((s) => s.tone)).toEqual(['main', 'accent', 'main', 'main'])
    expect(shards.map((s) => s.iconFill)).toEqual(['#fff', '#f17018', '#fff', '#fff'])
  })

  it('draws every piece in the main colour in the plain fallback, whatever accent is passed', () => {
    const shards = markShards('plain', '#f17018')
    expect(shards.every((s) => s.tone === 'main')).toBe(true)
    expect(shards.every((s) => s.iconFill === '#fff')).toBe(true)
  })

  it('keeps the same four pieces in both variants, so the animation and favicon need no change to switch', () => {
    expect(markShards('plain').map((s) => s.d)).toEqual(markShards('accent').map((s) => s.d))
    expect(markShards('accent')).toHaveLength(4)
  })
})
