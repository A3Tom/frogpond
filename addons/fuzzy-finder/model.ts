import type { Json, SearchItem, SearchProvider, SearchProviderResult } from '../../src/plugins/sdk'

export type FinderPreferences = { version: 1; disabledProviderIds: string[]; [key: string]: Json }
export type SearchMatch = SearchItem & { providerId: string; providerName: string; score: number }

export function emptyPreferences(): FinderPreferences { return { version: 1, disabledProviderIds: [] } }

export function readPreferences(value: unknown): FinderPreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Saved search settings are unsupported. Your data has been retained.')
  const saved = value as Record<string, Json>
  if (saved.version !== 1 || !Array.isArray(saved.disabledProviderIds) || !saved.disabledProviderIds.every(id => typeof id === 'string')) {
    throw new Error('Saved search settings are unsupported. Your data has been retained.')
  }
  return { ...saved, version: 1, disabledProviderIds: [...new Set(saved.disabledProviderIds)] }
}

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()
}

/** Lower scores favour exact names, then prefixes/words, then ordered fuzzy matches. */
function matchScore(text: string, term: string): number | null {
  if (text === term) return 0
  if (text.startsWith(term)) return 5 + Math.min(text.length - term.length, 50) / 100
  const offset = text.indexOf(term)
  if (offset >= 0) return 10 + (offset === 0 || /[\s/_.-]/.test(text[offset - 1]!) ? 0 : 4) + offset / 100
  let previous = -1
  let gaps = 0
  let first = 0
  for (let i = 0; i < term.length; i++) {
    const next = text.indexOf(term[i]!, previous + 1)
    if (next === -1) return null
    if (i === 0) first = next
    else gaps += next - previous - 1
    previous = next
  }
  return 30 + gaps + first / 10
}

export function rankResults(query: string, providers: SearchProvider[], snapshots: SearchProviderResult[], limit = 30): SearchMatch[] {
  const terms = normalize(query.trim()).split(/\s+/).filter(Boolean)
  if (!terms.length) return []
  const names = new Map(providers.map(provider => [provider.id, provider.name]))
  const matches: SearchMatch[] = []
  for (const snapshot of snapshots) {
    const providerName = names.get(snapshot.providerId)
    if (!providerName) continue
    for (const item of snapshot.items) {
      const title = normalize(item.title)
      const fields = [item.description, ...(item.keywords ?? []), item.url].filter((value): value is string => !!value).map(normalize)
      let score = 0
      let matched = true
      for (const term of terms) {
        const titleScore = matchScore(title, term)
        const secondary = fields.map(field => matchScore(field, term)).filter((value): value is number => value !== null)
        const best = Math.min(titleScore ?? Infinity, ...secondary.map(value => value + 20))
        if (!Number.isFinite(best)) { matched = false; break }
        score += best
      }
      if (matched) matches.push({ ...item, providerId: snapshot.providerId, providerName, score })
    }
  }
  return matches.sort((a, b) => a.score - b.score || a.title.localeCompare(b.title) || a.providerId.localeCompare(b.providerId) || a.id.localeCompare(b.id)).slice(0, limit)
}
