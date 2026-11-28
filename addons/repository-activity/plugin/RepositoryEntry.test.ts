import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { ActivityRepository } from '../shared/activity'
import RepositoryEntry from './RepositoryEntry.vue'

const observedAt = Date.parse('2026-11-28T12:00:00Z')
const repository: ActivityRepository = {
  id: '/data/repositories/personal/tools/frogpond', name: 'frogpond', fullName: 'personal/tools/frogpond',
  localPath: '/data/repositories/personal/tools/frogpond', remoteUrl: 'https://github.com/tom/frogpond',
  lastActivityAt: '2026-11-28T11:58:00Z', lastCommitAt: '2026-11-27T12:00:00Z', branch: 'main', dirty: true,
}

function open(overrides: Partial<ActivityRepository> = {}) {
  return mount(RepositoryEntry, { props: {
    repository: { ...repository, ...overrides }, kind: 'local', connectionName: 'Personal projects',
    observedAt, favourite: false, stale: false,
  } })
}

describe('compact repository entry', () => {
  it('separates relative parent categories and repository name without exposing the absolute path', async () => {
    const view = open()
    expect(view.get('.ra-parent').text()).toBe('personal / tools')
    expect(view.get('.ra-name').text()).toBe('frogpond')
    expect(view.get('.ra-name').attributes('href')).toBe('https://github.com/tom/frogpond')
    expect(view.text()).toContain('main')
    expect(view.text()).toContain('Uncommitted changes')
    expect(view.text()).not.toContain('/data/repositories')
    expect(view.findAll('[title]').every(element => !element.attributes('title')?.includes('/data/repositories'))).toBe(true)
    expect(view.text()).not.toMatch(/Local file activity|Last local commit|No web remote/)
    await view.get('button[aria-label="Favourite frogpond"]').trigger('click')
    expect(view.emitted('toggleFavourite')).toHaveLength(1)
    await view.setProps({ favourite: true })
    expect(view.get('button').attributes('aria-label')).toBe('Unfavourite frogpond')
    expect(view.get('button').attributes('aria-pressed')).toBe('true')
    view.unmount()
  })

  it.each([
    ['2026-11-28T11:59:50Z', 'Just now'],
    ['2026-11-28T11:59:00Z', '1 minute'],
    ['2026-11-28T11:58:00Z', '2 minutes'],
    ['2026-11-28T11:00:00Z', '1 hour'],
    ['2026-11-27T20:00:00Z', '16 hours'],
    ['2026-08-23T12:00:00Z', '23 Aug 2026'],
  ])('shows compact activity time for %s', (lastActivityAt, expected) => {
    const view = open({ lastActivityAt })
    expect(view.get('time').text()).toBe(expected)
    expect(view.get('time').attributes('datetime')).toBe(lastActivityAt)
    view.unmount()
  })

  it('uses the connection name for repositories directly inside a root and does not link unsafe remotes', () => {
    const view = open({ fullName: 'frogpond', remoteUrl: 'javascript:alert(1)', lastActivityAt: null })
    expect(view.get('.ra-parent').text()).toBe('Personal projects')
    expect(view.get('.ra-name').element.tagName).toBe('STRONG')
    expect(view.find('.ra-remote').exists()).toBe(false)
    expect(view.get('.ra-entry-time').attributes('aria-label')).toBe('Activity time unavailable')
    view.unmount()
  })

  it('opens the local project in VS Code and places a separate safe remote action below it', () => {
    const view = open()
    const folder = view.get('a[aria-label="Open frogpond in VS Code"]')
    const remote = view.get('a[aria-label="Open remote for frogpond"]')
    expect(folder.attributes('href')).toBe('vscode://file/data/repositories/personal/tools/frogpond/')
    expect(folder.attributes('draggable')).toBe('false')
    expect(remote.attributes()).toMatchObject({
      href: 'https://github.com/tom/frogpond', target: '_blank', rel: 'noopener noreferrer', draggable: 'false',
    })
    expect(view.get('.ra-entry-actions').findAll('a').map(link => link.attributes('aria-label')))
      .toEqual(['Open frogpond in VS Code', 'Open remote for frogpond'])
    expect(view.get('.ra-name').attributes('draggable')).toBe('false')
    view.unmount()
  })

  it.each([
    ['/data/My project #1?/café%folder', 'vscode://file/data/My%20project%20%231%3F/caf%C3%A9%25folder/'],
    ['/data/project/', 'vscode://file/data/project/'],
    ['C:\\Projects\\My repo', 'vscode://file/C%3A/Projects/My%20repo/'],
  ])('encodes the project directory %s without treating its names as URL syntax', (localPath, expected) => {
    const view = open({ localPath })
    expect(view.get('a.ra-entry-icon').attributes('href')).toBe(expected)
    expect(view.text()).not.toContain(localPath)
    view.unmount()
  })

  it.each([null, '', 'relative/project', 'javascript:alert(1)', '/invalid\ud800'])('keeps the folder decorative when there is no valid absolute local path: %s', localPath => {
    const view = open({ localPath })
    expect(view.find('a.ra-entry-icon').exists()).toBe(false)
    expect(view.get('.ra-entry-icon').attributes('aria-hidden')).toBe('true')
    expect(view.find('a.ra-remote').exists()).toBe(true)
    view.unmount()
  })

  it('does not offer a local editor launch for a GitHub-only repository', async () => {
    const view = open({ localPath: null })
    await view.setProps({ kind: 'github' })
    expect(view.find('a.ra-entry-icon').exists()).toBe(false)
    expect(view.get('.ra-entry-icon').classes()).toContain('ra-entry-icon--github')
    expect(view.find('a.ra-remote').exists()).toBe(true)
    view.unmount()
  })
})
