import { describe, expect, it } from 'vitest'
import type { SearchProviderResult } from '../../src/plugins/sdk'
import { rankResults, readPreferences } from './model'

const providers = [{ id: 'links', name: 'Links' }, { id: 'repos', name: 'Repositories' }]
const snapshots: SearchProviderResult[] = [
  { providerId: 'links', items: [{ id: '1', title: 'Frogpond guide', keywords: ['documentation'] }] },
  { providerId: 'repos', items: [
    { id: '1', title: 'Frogpond', description: 'Personal tools' },
    { id: '2', title: 'Frog and pond', keywords: ['garden'] },
    { id: '3', title: 'Résumé', description: 'Profile' },
  ] },
]

describe('fuzzy ranking', () => {
  it('ranks exact names before prefixes and ordered fuzzy matches', () => {
    expect(rankResults('frogpond', providers, snapshots).map(item => item.title)).toEqual(['Frogpond', 'Frogpond guide', 'Frog and pond'])
    expect(rankResults('frgpd', providers, snapshots).map(item => item.title)).toContain('Frogpond')
    expect(rankResults('dnopgorf', providers, snapshots)).toEqual([])
  })
  it('requires every word, supports keywords and folds accents and case', () => {
    expect(rankResults('FROG documentation', providers, snapshots).map(item => item.providerId)).toEqual(['links'])
    expect(rankResults('resume', providers, snapshots)[0]?.title).toBe('Résumé')
    expect(rankResults('frog missing', providers, snapshots)).toEqual([])
  })
  it('excludes deselected providers even if a stale snapshot still contains them', () => {
    expect(rankResults('frogpond', [providers[1]!], snapshots).map(item => item.providerId)).toEqual(['repos', 'repos'])
    expect(rankResults(' ', providers, snapshots)).toEqual([])
  })
})

describe('search preferences', () => {
  it('keeps unknown compatible fields and exclusions for temporarily absent providers', () => {
    expect(readPreferences({ version: 1, disabledProviderIds: ['links', 'gone', 'links'], future: 'keep' }))
      .toEqual({ version: 1, disabledProviderIds: ['links', 'gone'], future: 'keep' })
  })
  it('rejects future or malformed records for retention', () => {
    for (const saved of [null, { version: 2, disabledProviderIds: [] }, { version: 1, disabledProviderIds: [42] }]) {
      expect(() => readPreferences(saved)).toThrow('retained')
    }
  })
})
