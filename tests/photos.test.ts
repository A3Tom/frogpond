import { describe, expect, it } from 'vitest'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { backgroundPhotos, fallbackPhoto, getDailyPhoto } from '../src/services/photos'

describe('daily photographs', () => {
  it('keeps one photograph throughout a local calendar day', () => {
    const morning = new Date(2026, 10, 26, 0, 1)
    const evening = new Date(2026, 10, 26, 23, 59)
    expect(getDailyPhoto(morning)).toBe(getDailyPhoto(evening))
  })

  it('advances on every adjacent local date, including daylight-saving boundaries', () => {
    for (const [month, day] of [[2, 28], [2, 29], [9, 24], [9, 25], [11, 31]]) {
      const today = new Date(2026, month!, day!, 12)
      const tomorrow = new Date(2026, month!, day! + 1, 12)
      expect(getDailyPhoto(today)).not.toBe(getDailyPhoto(tomorrow))
    }
  })

  it('previews other photos and wraps the finite offline catalog', () => {
    const date = new Date(2026, 10, 26)
    expect(getDailyPhoto(date)).toBe(fallbackPhoto)
    expect(getDailyPhoto(date, 1)).toBe(backgroundPhotos[1])
    expect(getDailyPhoto(date, backgroundPhotos.length)).toBe(fallbackPhoto)
    expect(getDailyPhoto(date, -1)).toBe(backgroundPhotos.at(-1))
    expect(getDailyPhoto(new Date(2026, 10, 25))).toBe(backgroundPhotos.at(-1))
  })

  it('handles invalid dates and offsets safely', () => {
    const date = new Date(2026, 10, 26)
    expect(getDailyPhoto(new Date('invalid'))).toBe(fallbackPhoto)
    expect(getDailyPhoto(date, Number.NaN)).toBe(getDailyPhoto(date))
    expect(getDailyPhoto(date, Number.POSITIVE_INFINITY)).toBe(getDailyPhoto(date))
  })

  it('ships every catalog entry as a real offline JPEG with source attribution', () => {
    expect(new Set(backgroundPhotos.map((photo) => photo.id)).size).toBe(backgroundPhotos.length)

    for (const photo of backgroundPhotos) {
      const path = resolve(process.cwd(), 'public', photo.imageUrl)
      const bytes = readFileSync(path)
      expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
      expect(statSync(path).size).toBeGreaterThan(50_000)
      expect(new URL(photo.sourceUrl).protocol).toBe('https:')
      expect(new URL(photo.creditUrl).protocol).toBe('https:')
      expect(photo.photographer.length).toBeGreaterThan(0)
      expect(photo.license.length).toBeGreaterThan(0)
    }
  })
})
