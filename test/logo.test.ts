import { describe, expect, it } from 'vitest'
import { iconSvg, shardsFor } from '../src/utils/logo-shapes'

describe('shardsFor', () => {
  it('colours only the crossbar in the accent variant, so the letter stays readable as an R', () => {
    const shards = shardsFor('accent', '#f17018')
    expect(shards.map((s) => s.tone)).toEqual(['main', 'accent', 'main', 'main'])
    expect(shards.map((s) => s.iconFill)).toEqual(['#fff', '#f17018', '#fff', '#fff'])
  })

  it('draws every piece in the main colour in the plain fallback, whatever accent is passed', () => {
    const shards = shardsFor('plain', '#f17018')
    expect(shards.every((s) => s.tone === 'main')).toBe(true)
    expect(shards.every((s) => s.iconFill === '#fff')).toBe(true)
  })

  it('keeps the same four pieces in both variants, so the animation and favicon need no change to switch', () => {
    expect(shardsFor('plain', '#000').map((s) => s.d)).toEqual(shardsFor('accent', '#000').map((s) => s.d))
    expect(shardsFor('accent', '#000')).toHaveLength(4)
  })
})

describe('iconSvg', () => {
  it('draws the accent colour exactly once in the accent variant and never in the plain one', () => {
    const count = (svg: string) => (svg.match(/#f17018/g) ?? []).length
    expect(count(iconSvg(shardsFor('accent', '#f17018'), '#6673b6'))).toBe(1)
    expect(count(iconSvg(shardsFor('plain', '#f17018'), '#6673b6'))).toBe(0)
  })

  it('renders at the requested pixel size without changing the drawing', () => {
    const small = iconSvg(shardsFor('accent', '#f17018'), '#6673b6', 16)
    const large = iconSvg(shardsFor('accent', '#f17018'), '#6673b6', 512)
    expect(small).toContain('width="16" height="16"')
    expect(large).toContain('width="512" height="512"')
    expect(small.replace(/width="16" height="16"/, '')).toBe(large.replace(/width="512" height="512"/, ''))
  })
})
