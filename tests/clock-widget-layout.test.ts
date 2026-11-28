import { describe, expect, it } from 'vitest'
import { clockWidgetLayout } from '../src/composables/useClockWidgetLayout'

const box = (top: number, bottom: number, left = 200, right = 600) => ({ top, bottom, left, right })

describe('space beneath an anchored clock', () => {
  it('keeps existing surfaces in place when the widget fits', () => {
    expect(clockWidgetLayout({ widget: box(400, 480), naturalHeight: 80, columns: [], footer: box(720, 775, 0, 800) }))
      .toEqual({ height: 80, columnsOffset: 0, footerOffset: 0 })
  })

  it('retains a full tile row on a short screen and moves the complete footer below it once', () => {
    const result = clockWidgetLayout({ widget: box(316, 500), naturalHeight: 184, columns: [], footer: box(345, 409, 0, 800) })
    expect(result.height).toBe(96)
    expect(result.footerOffset).toBe(83)
    expect(345 + result.footerOffset).toBe(316 + result.height + 16)
  })

  it('makes room for a lower side-widget band without moving a footer that already clears it', () => {
    const result = clockWidgetLayout({ widget: box(290, 480, 23, 356), naturalHeight: 190, columns: [box(345, 486, 12, 181)], footer: box(565, 629, 0, 390) })
    expect(result.height).toBe(96)
    expect(345 + result.columnsOffset).toBeGreaterThanOrEqual(290 + result.height + 16)
    expect(565 + result.footerOffset).toBeGreaterThanOrEqual(486 + result.columnsOffset + 16)
    expect(result.footerOffset).toBe(0)
  })

  it('leaves side columns beside the clock untouched and caps long widget content', () => {
    const result = clockWidgetLayout({ widget: box(400, 900, 300, 700), naturalHeight: 500, columns: [box(100, 600, 20, 220), box(100, 600, 780, 980)], footer: box(820, 884, 0, 1000) })
    expect(result).toEqual({ height: 224, columnsOffset: 0, footerOffset: 0 })
  })

  it('does not inflate content shorter than a complete tile row', () => {
    expect(clockWidgetLayout({ widget: box(316, 350), naturalHeight: 34, columns: [], footer: box(345, 409) }).height).toBe(34)
  })
})
