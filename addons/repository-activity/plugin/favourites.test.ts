import { describe, expect, it } from 'vitest'
import { favouriteKey, moveFavourite, readPreferences, type Favourite } from './favourites'

function favourite(connectionId: string, repositoryId = 'project'): Favourite {
  return {
    connectionId,
    sourceId: 'local.repositories',
    connectionRevision: 1,
    repository: {
      id: repositoryId, name: 'project', fullName: 'personal/project',
      remoteUrl: 'https://github.com/tom/project', localPath: '/repositories/personal/project',
      lastActivityAt: '2026-11-28T12:00:00Z', lastCommitAt: null, branch: 'main', dirty: true,
    },
  }
}

const key = (item: Favourite) => favouriteKey(item.connectionId, item.repository.id)

describe('repository favourites preferences', () => {
  it('reads independent identities and detached validated snapshots', () => {
    const saved = { version: 1, favourites: [favourite('personal'), favourite('work')] }
    const parsed = readPreferences(saved)
    expect(parsed).toEqual(saved)
    expect(parsed.favourites[0]).not.toBe(saved.favourites[0])
    expect(parsed.favourites[0]!.repository).not.toBe(saved.favourites[0]!.repository)
    saved.favourites[0]!.repository.name = 'changed elsewhere'
    expect(parsed.favourites[0]!.repository.name).toBe('project')
  })

  it('reads Azure snapshots alongside existing version-one Local and GitHub favourites', () => {
    const local = favourite('disk')
    const github: Favourite = { ...favourite('personal'), sourceId: 'github.repositories' }
    const azure: Favourite = {
      ...favourite('work'), sourceId: 'azure.devops',
      repository: { ...favourite('work').repository, localPath: null, remoteUrl: 'https://dev.azure.com/team/project/_git/repo' },
    }
    const saved = { version: 1, favourites: [local, github, azure] }
    expect(readPreferences(saved)).toEqual(saved)
    expect(readPreferences(saved).favourites[2]!.repository).not.toBe(azure.repository)
  })

  it('keeps older preferences expanded by default and detaches saved section states', () => {
    expect(readPreferences({ version: 1, favourites: [] }).collapsed).toBeUndefined()
    const saved = { version: 1, favourites: [favourite('work')], collapsed: { favourites: true, recent: false } }
    const parsed = readPreferences(saved)
    expect(parsed).toEqual(saved)
    expect(parsed.collapsed).not.toBe(saved.collapsed)
    saved.collapsed.favourites = false
    expect(parsed.collapsed).toEqual({ favourites: true, recent: false })
  })

  it.each([
    null, true, [], {}, { favourites: true }, { favourites: true, recent: 'yes' },
  ])('rejects malformed collapsed section preferences without changing them', collapsed => {
    const saved = { version: 1, favourites: [favourite('work')], collapsed }
    const before = JSON.stringify(saved)
    expect(() => readPreferences(saved)).toThrow('Your data has been retained.')
    expect(JSON.stringify(saved)).toBe(before)
  })

  it.each([
    null, [], { version: 2, favourites: [] }, { version: 1 },
    { version: 1, favourites: [null] },
    { version: 1, favourites: [{ ...favourite('work'), connectionRevision: -1 }] },
    { version: 1, favourites: [{ ...favourite('work'), connectionRevision: 1.5 }] },
    { version: 1, favourites: [{ ...favourite('work'), sourceId: 'other.source' }] },
    { version: 1, favourites: [{ ...favourite('work'), connectionId: '' }] },
  ])('rejects unknown or malformed preferences without mutating them', saved => {
    const before = JSON.stringify(saved)
    expect(() => readPreferences(saved)).toThrow('Your data has been retained.')
    expect(JSON.stringify(saved)).toBe(before)
  })

  it.each([
    { remoteUrl: 'javascript:alert(1)' },
    { remoteUrl: 'https://github.com/tom/project?token=secret' },
    { lastActivityAt: 'yesterday' },
    { dirty: 'yes' },
  ])('validates saved repository snapshots with the shared source contract', invalid => {
    const item = favourite('work')
    expect(() => readPreferences({ version: 1, favourites: [{ ...item, repository: { ...item.repository, ...invalid } }] }))
      .toThrow('unsupported format')
  })

  it('rejects duplicate connection/repository identities but keeps clone identities distinct', () => {
    expect(() => readPreferences({ version: 1, favourites: [favourite('work'), favourite('work')] })).toThrow('unsupported format')
    expect(readPreferences({ version: 1, favourites: [favourite('work', '/first/project'), favourite('work', '/second/project')] }).favourites)
      .toHaveLength(2)
    expect(favouriteKey('a', 'b,c')).not.toBe(favouriteKey('a,b', 'c'))
  })

  it('moves favourites in both directions without discarding hidden entries or changing the original', () => {
    const saved = [favourite('one'), favourite('hidden'), favourite('two'), favourite('three')]
    const forward = moveFavourite(saved, key(saved[0]!), key(saved[2]!))
    expect(forward.map(item => item.connectionId)).toEqual(['hidden', 'two', 'one', 'three'])
    const backward = moveFavourite(forward, key(saved[3]!), key(saved[2]!))
    expect(backward.map(item => item.connectionId)).toEqual(['hidden', 'three', 'two', 'one'])
    expect(saved.map(item => item.connectionId)).toEqual(['one', 'hidden', 'two', 'three'])
    expect(moveFavourite(saved, 'missing', key(saved[0]!))).toBe(saved)
    expect(moveFavourite(saved, key(saved[0]!), 'missing')).toBe(saved)
    expect(moveFavourite(saved, key(saved[0]!), key(saved[0]!))).toBe(saved)
  })
})
