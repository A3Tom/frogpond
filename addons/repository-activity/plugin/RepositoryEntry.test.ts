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
    expect(view.get('.ra-name').attributes('href')).toBe('vscode://file/data/repositories/personal/tools/frogpond/?windowId=_blank')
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
    expect(view.get('.ra-name').attributes('href')).toBe('vscode://file/data/repositories/personal/tools/frogpond/?windowId=_blank')
    expect(view.find('.ra-remote').exists()).toBe(false)
    expect(view.get('.ra-entry-time').attributes('aria-label')).toBe('Activity time unavailable')
    view.unmount()
  })

  it('opens the title and folder in VS Code without replacing another project, with a separate remote action', () => {
    const view = open()
    const folder = view.get('a.ra-entry-icon')
    const title = view.get('a.ra-name')
    const remote = view.get('a[aria-label="Open frogpond on GitHub"]')
    for (const link of [folder, title]) {
      expect(link.attributes()).toMatchObject({
        href: 'vscode://file/data/repositories/personal/tools/frogpond/?windowId=_blank',
        'aria-label': 'Open frogpond in VS Code', draggable: 'false',
      })
      expect(link.attributes('target')).toBeUndefined()
    }
    expect(remote.attributes()).toMatchObject({
      href: 'https://github.com/tom/frogpond', target: '_blank', rel: 'noopener noreferrer', draggable: 'false',
    })
    expect(view.get('.ra-entry-actions').findAll('a').map(link => link.attributes('aria-label')))
      .toEqual(['Open frogpond in VS Code', 'Open frogpond on GitHub'])
    expect(view.get('.ra-name').attributes('draggable')).toBe('false')
    view.unmount()
  })

  it.each([
    ['/data/My project #1?/café%folder', 'vscode://file/data/My%20project%20%231%3F/caf%C3%A9%25folder/?windowId=_blank'],
    ['/data/project/', 'vscode://file/data/project/?windowId=_blank'],
    ['C:\\Projects\\My repo', 'vscode://file/C%3A/Projects/My%20repo/?windowId=_blank'],
    ['D:/Projects/café #1', 'vscode://file/D%3A/Projects/caf%C3%A9%20%231/?windowId=_blank'],
    ['\\\\server\\Shared projects\\My repo', 'vscode://file//server/Shared%20projects/My%20repo/?windowId=_blank'],
    ['\\\\server.example.test\\Projects\\My repo', 'vscode://file//server.example.test/Projects/My%20repo/?windowId=_blank'],
  ])('encodes the project directory %s without treating its names as URL syntax', (localPath, expected) => {
    const view = open({ localPath })
    expect(view.get('a.ra-entry-icon').attributes('href')).toBe(expected)
    expect(view.get('a.ra-name').attributes('href')).toBe(expected)
    expect(view.text()).not.toContain(localPath)
    view.unmount()
  })

  it.each([null, '', 'relative/project', 'C:relative\\project', '\\\\server', '\\\\?\\C:\\project', 'javascript:alert(1)', '/invalid\ud800'])('keeps the folder decorative when there is no valid absolute local path: %s', localPath => {
    const view = open({ localPath })
    expect(view.find('a.ra-entry-icon').exists()).toBe(false)
    expect(view.get('.ra-entry-icon').attributes('aria-hidden')).toBe('true')
    expect(view.find('a.ra-remote').exists()).toBe(true)
    expect(view.get('a.ra-name').attributes('href')).toBe('https://github.com/tom/frogpond')
    view.unmount()
  })

  it('does not offer a local editor launch for a GitHub-only repository', async () => {
    const view = open({ localPath: null })
    await view.setProps({ kind: 'github' })
    expect(view.find('a.ra-entry-icon').exists()).toBe(false)
    expect(view.get('.ra-entry-icon').classes()).toContain('ra-entry-icon--github')
    expect(view.find('a.ra-remote').exists()).toBe(true)
    expect(view.get('a.ra-name').attributes()).toMatchObject({
      href: 'https://github.com/tom/frogpond', target: '_blank', rel: 'noopener noreferrer',
    })
    view.unmount()
  })

  it.each([
    ['https://github.com/tom/frogpond', 'github', 'Open frogpond on GitHub'],
    ['https://GITHUB.COM/tom/frogpond', 'github', 'Open frogpond on GitHub'],
    ['https://dev.azure.com/team/project/_git/frogpond', 'devops', 'Open frogpond on Azure DevOps'],
    ['https://team.visualstudio.com/project/_git/frogpond', 'devops', 'Open frogpond on Azure DevOps'],
    ['https://gitlab.com/tom/frogpond', 'generic', 'Open remote for frogpond'],
    ['https://github.com.example.org/tom/frogpond', 'generic', 'Open remote for frogpond'],
    ['https://dev.azure.com.example.org/tom/frogpond', 'generic', 'Open remote for frogpond'],
    ['https://team.visualstudio.com.example.org/tom/frogpond', 'generic', 'Open remote for frogpond'],
    ['https://notvisualstudio.com/tom/frogpond', 'generic', 'Open remote for frogpond'],
  ])('identifies the remote provider from the hostname for %s', (remoteUrl, provider, label) => {
    const view = open({ remoteUrl })
    const remote = view.get('a.ra-remote')
    expect(remote.classes()).toContain(`ra-remote--${provider}`)
    expect(remote.attributes('aria-label')).toBe(label)
    expect(remote.get('svg').attributes('viewBox')).toBe(provider === 'generic' ? '0 0 20 20' : '0 0 24 24')
    expect(view.get('a.ra-entry-icon').attributes('href')).toBe('vscode://file/data/repositories/personal/tools/frogpond/?windowId=_blank')
    view.unmount()
  })

  it('does not show a remote action for a repository without a remote', () => {
    const view = open({ remoteUrl: null })
    expect(view.find('.ra-remote').exists()).toBe(false)
    expect(view.find('a.ra-entry-icon').exists()).toBe(true)
    expect(view.get('a.ra-name').attributes('href')).toBe('vscode://file/data/repositories/personal/tools/frogpond/?windowId=_blank')
    view.unmount()
  })
})
