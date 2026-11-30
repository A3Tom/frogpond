import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Json, PluginContext, QueryResult, SafeConnection, ViewContext } from '../../../src/plugins/sdk'
import type { Pipeline, PipelineCatalog, PipelineDetails, PipelineKind } from '../shared/pipelines'
import PipelineView from './PipelineView.vue'
import { projectKey, readPreferences } from './favourites'

let wrapper: VueWrapper | undefined
let attached: HTMLElement | undefined
afterEach(() => { wrapper?.unmount(); wrapper = undefined; attached?.remove(); attached = undefined })
function connection(id: string, sourceId = 'github.repositories'): SafeConnection { return { id, sourceId, name: id, revision: 1, status: 'connected' } }
function pipeline(name: string, kind: PipelineKind = 'github', active = false): Pipeline {
  const base = kind === 'github' ? 'https://github.com/team/project' : 'https://dev.azure.com/team/project'
  return {
    id: 'same-pipeline', providerId: '10', scope: kind === 'github' ? 'team/project' : 'project-id', name, group: kind === 'github' ? 'team/project' : 'Project', url: `${base}/actions`,
    runs: [{ id: '20', name: `${name} #20`, url: `${base}/actions/runs/20`, status: active ? 'running' : 'succeeded', branch: 'main', startedAt: '2026-11-30T10:00:00Z', finishedAt: active ? null : '2026-11-30T10:10:00Z', updatedAt: '2026-11-30T10:10:00Z' }],
  }
}
function catalog(item: Pipeline, kind: PipelineKind = 'github'): PipelineCatalog { return { version: 1, kind, scannedAt: '2026-11-30T10:15:00Z', notices: [], pipelines: [item] } }
function progress(kind: PipelineKind = 'github'): PipelineDetails {
  return {
    version: 1, kind, pipelineId: '10', runId: '20', notices: kind === 'github' ? ['GitHub exposes jobs and steps rather than stages.'] : [],
    stages: kind === 'azure' ? [{ id: 'stage', name: 'Deploy', status: 'running' }] : [],
    jobs: [{ id: 'job', name: 'Build app', status: 'running', stageId: kind === 'azure' ? 'stage' : null, progress: null, steps: [{ id: '1', name: 'Checkout', status: 'succeeded' }, { id: '2', name: 'Compile', status: 'running' }, { id: '3', name: 'Publish', status: 'queued' }] }],
  }
}
function json(value: unknown): Json { return JSON.parse(JSON.stringify(value)) as Json }
function result(id: string, data: unknown, status: QueryResult['status'] = 'fresh', fetchedAt = 1234): QueryResult { return { connectionId: id, data: json(data), status, fetchedAt } }
function setup(initial: SafeConnection[], initialSaved?: Json, header = false) {
  let connections = initial
  let saved = initialSaved
  let notify = () => {}
  let notifyStorage = () => {}
  const controller = new AbortController()
  const query = vi.fn<PluginContext['query']>()
  const unsubscribe = vi.fn(() => { notify = () => {} })
  const unsubscribeStorage = vi.fn(() => { notifyStorage = () => {} })
  const write = vi.fn((value: Json) => { saved = structuredClone(value); notifyStorage() })
  const context: PluginContext = {
    id: 'pipeline.activity', signal: controller.signal,
    storage: { read: fallback => structuredClone(saved === undefined ? fallback : saved) as typeof fallback, write, subscribe: listener => { notifyStorage = listener; return unsubscribeStorage } },
    connections: { list: () => connections, subscribe: listener => { notify = listener; return unsubscribe } }, query, openPanel: vi.fn(), reportError: vi.fn(),
  }
  const view: ViewContext = { kind: 'panel', signal: controller.signal, reportError: vi.fn(), ...(header ? { setPanelActions: vi.fn() } : {}) }
  return {
    context, view, query, write, unsubscribe, unsubscribeStorage,
    saved: () => saved,
    update(next: SafeConnection[]) { connections = next; notify() },
    updateStorage(value: Json) { saved = structuredClone(value); notifyStorage() },
    open(attachTo?: HTMLElement) { wrapper = mount(PipelineView, { props: { context, view }, ...(attachTo ? { attachTo } : {}) }); return wrapper },
  }
}
function names(view: VueWrapper, list = '.pa-recent'): string[] { return view.findAll(`${list} .pa-name`).map(item => item.text()) }

describe('Pipelines drawer', () => {
  it('offers only selected provider filters and filters projects without reads', async () => {
    const github = connection('personal')
    const azure = connection('work', 'azure.devops')
    const state = setup([github, azure, connection('disk', 'local.repositories')])
    state.query.mockImplementation(async id => result(id, catalog(pipeline(id, id === 'work' ? 'azure' : 'github', id === 'work'), id === 'work' ? 'azure' : 'github')))
    const view = state.open()
    await flushPromises()
    expect(view.findAll('.pa-filters button').map(item => item.text())).toEqual(['All', 'GitHub', 'Azure DevOps'])
    expect(names(view)).toEqual(['work', 'personal'])
    expect(state.query).toHaveBeenCalledTimes(2)
    await view.get('.pa-active-filter').trigger('click')
    expect(names(view)).toEqual(['work'])
    await view.get('.pa-active-filter').trigger('click')
    await view.get('input[type="search"]').setValue('personal')
    expect(names(view)).toEqual(['personal'])
    await view.get('input[type="search"]').setValue('')
    await view.findAll('.pa-filters button')[2]!.trigger('click')
    state.update([github])
    await flushPromises()
    expect(view.findAll('.pa-filters button').map(item => item.text())).toEqual(['All', 'GitHub'])
    expect(view.get('.pa-filters button').attributes('aria-pressed')).toBe('true')
    expect(names(view)).toEqual(['personal'])
  })

  it('loads jobs on expansion, shows stage/status/step progress and refreshes expanded runs with cache identity', async () => {
    const state = setup([connection('work', 'azure.devops')])
    state.query.mockImplementation(async (id, _capability, params) => result(id, (params as { kind: string }).kind === 'catalog' ? catalog(pipeline('CI', 'azure', true), 'azure') : progress('azure')))
    const view = state.open()
    await flushPromises()
    expect(state.query).toHaveBeenCalledTimes(1)
    await view.get('[aria-label="Show details for CI #20"]').trigger('click')
    await flushPromises()
    expect(state.query.mock.calls[1]![2]).toEqual({ kind: 'run', scope: 'project-id', pipelineId: '10', runId: '20' })
    expect(view.get('[aria-label="Stages"]').text()).toContain('DeployRunning')
    expect(view.get('[aria-label="Jobs"]').text()).toContain('Build appRunning')
    expect(view.text()).toContain('1 of 3 steps finished')
    expect(view.text()).toContain('Compile')
    expect(view.get('progress').attributes('value')).toBe('33')
    await view.get('.pa-refresh').trigger('click')
    await flushPromises()
    expect(state.query).toHaveBeenCalledTimes(4)
    const refreshedDetail = state.query.mock.calls.find(call => (call[2] as { kind: string }).kind === 'run' && call[3]?.refresh)
    expect(refreshedDetail?.[3]).toMatchObject({ refresh: true, seenAt: 1234 })
    expect(view.text()).toContain('Checked')
    expect(state.view.reportError).not.toHaveBeenCalled()
  })

  it('groups pipelines by project and sorts projects and pipelines by latest run, keeping no-run pipelines last', async () => {
    function item(name: string, scope: string, timestamp: string | null, active = false): Pipeline {
      const value = { ...pipeline(name, 'github', active), id: `${scope}:${name}`, scope, group: scope }
      value.runs = timestamp ? value.runs.map(run => ({ ...run, startedAt: timestamp, updatedAt: timestamp, finishedAt: active ? null : timestamp })) : []
      return value
    }
    const state = setup([connection('personal')])
    state.query.mockResolvedValue(result('personal', {
      ...catalog(pipeline('ignored')),
      pipelines: [
        item('Older active', 'team/app', '2026-11-30T08:00:00Z', true),
        item('No runs', 'team/app', null),
        item('Other project', 'team/service', '2026-11-30T11:00:00Z'),
        item('Latest', 'team/app', '2026-11-30T12:00:00Z'),
        item('Never run', 'team/unused', null),
      ],
    }))
    const view = state.open(); await flushPromises()
    expect(view.findAll('.pa-project-name').map(heading => heading.text())).toEqual(['team/app', 'team/service', 'team/unused'])
    expect(view.findAll('.pa-project')[0]!.findAll('.pa-name').map(entry => entry.text())).toEqual(['Latest', 'Older active', 'No runs'])
    await view.get('[aria-label="Favourite Latest"]').trigger('click')
    expect(names(view, '.pa-favourites')).toEqual(['Latest'])
    expect(names(view)).toEqual(['Other project', 'Older active', 'No runs', 'Never run'])
    expect(readPreferences(state.saved()).favourites.map(favourite => favourite.pipeline.id)).toEqual(['team/app:Latest'])
    expect(view.findAll('.pa-project-name').map(heading => heading.text())).toEqual(['team/service', 'team/app', 'team/unused'])
    await view.get('.pa-active-filter').trigger('click')
    expect(view.findAll('.pa-project-name').map(heading => heading.text())).toEqual(['team/app'])
    expect(names(view)).toEqual(['Older active'])
    await view.get('.pa-active-filter').trigger('click')
    await view.get('input[type="search"]').setValue('service')
    expect(view.findAll('.pa-project-name').map(heading => heading.text())).toEqual(['team/service'])
    expect(state.query).toHaveBeenCalledTimes(1)
  })

  it('keeps identically named projects in different scopes and connections separate', async () => {
    const state = setup([connection('work', 'azure.devops'), connection('personal', 'azure.devops')])
    const first = { ...pipeline('Build app', 'azure'), id: 'scope-a:10', scope: 'scope-a', group: 'Shared name' }
    const second = { ...pipeline('Deploy app', 'azure'), id: 'scope-b:10', scope: 'scope-b', group: 'Shared name' }
    state.query.mockImplementation(async id => result(id, { ...catalog(first, 'azure'), pipelines: id === 'work' ? [first, second] : [first] }))
    const view = state.open(); await flushPromises()
    expect(view.findAll('.pa-project')).toHaveLength(3)
    expect(view.findAll('.pa-project').every(project => project.findAll('.pa-name').length === 1)).toBe(true)
    await view.findAll('[aria-label="Favourite Build app"]')[0]!.trigger('click')
    expect(names(view, '.pa-favourites')).toEqual(['Build app'])
    expect(names(view).sort()).toEqual(['Build app', 'Deploy app'])
  })

  it('remembers project collapse independently by connection and scope without refetching or losing open details', async () => {
    attached = document.createElement('div'); document.body.append(attached)
    const state = setup([connection('work', 'azure.devops'), connection('personal', 'azure.devops')], json({ version: 1, favourites: [], collapsed: { favourites: true, pipelines: false } }))
    const first = { ...pipeline('Build app', 'azure'), id: 'scope-a:10', scope: 'scope-a', group: 'Shared name' }
    const second = { ...pipeline('Deploy app', 'azure'), id: 'scope-b:10', scope: 'scope-b', group: 'Shared name' }
    state.query.mockImplementation(async (id, _capability, params) => result(id, (params as { kind: string }).kind === 'run' ? progress('azure') : { ...catalog(first, 'azure'), pipelines: id === 'work' ? [first, second] : [first] }))
    let view = state.open(attached); await flushPromises()
    const project = view.findAll('.pa-project').find(item => item.attributes('data-project-key') === projectKey('work', 'scope-a'))!
    const toggle = project.get('.pa-project-toggle')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(toggle.attributes('aria-controls')).toBe(project.get('.pa-project-body').attributes('id'))
    await project.get('.pa-progress-toggle').trigger('click'); await flushPromises()
    expect(state.query).toHaveBeenCalledTimes(3)
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(project.get('.pa-project-body').isVisible()).toBe(false)
    expect(view.findAll('.pa-project').filter(item => item.get('.pa-project-body').isVisible())).toHaveLength(2)
    expect(readPreferences(state.saved())).toMatchObject({ collapsed: { favourites: true, pipelines: false }, collapsedProjects: [projectKey('work', 'scope-a')], favourites: [] })
    await toggle.trigger('click')
    expect(project.get('.pa-project-body').isVisible()).toBe(true)
    expect(project.get('.pa-progress-toggle').attributes('aria-expanded')).toBe('true')
    expect(project.get('.pa-progress').text()).toContain('Build app')
    expect(state.query).toHaveBeenCalledTimes(3)
    await toggle.trigger('click')
    view.unmount(); view = state.open(attached); await flushPromises()
    const reopened = view.findAll('.pa-project').find(item => item.attributes('data-project-key') === projectKey('work', 'scope-a'))!
    expect(reopened.get('.pa-project-toggle').attributes('aria-expanded')).toBe('false')
    expect(reopened.get('.pa-project-body').isVisible()).toBe(false)
    await view.get('input[type="search"]').setValue('Deploy')
    expect(view.findAll('.pa-project')).toHaveLength(1)
    await view.get('input[type="search"]').setValue('')
    expect(view.findAll('.pa-project').find(item => item.attributes('data-project-key') === projectKey('work', 'scope-a'))!.get('.pa-project-body').isVisible()).toBe(false)
  })

  it('moves focus to the project toggle when storage collapses its content or a favourite returns to it', async () => {
    attached = document.createElement('div'); document.body.append(attached)
    const state = setup([connection('work')])
    state.query.mockResolvedValue(result('work', catalog(pipeline('CI'))))
    const view = state.open(attached); await flushPromises()
    view.get<HTMLButtonElement>('.pa-favourite').element.focus()
    state.updateStorage({ version: 1, favourites: [], collapsedProjects: [projectKey('work', 'team/project')] })
    await flushPromises()
    expect(document.activeElement).toBe(view.get('.pa-project-toggle').element)
    await view.get('.pa-project-toggle').trigger('click')
    await view.get('.pa-favourite').trigger('click')
    expect(names(view, '.pa-favourites')).toEqual(['CI'])
    state.updateStorage(json({ ...readPreferences(state.saved()), collapsedProjects: [projectKey('work', 'team/project')] }))
    await flushPromises()
    await view.get('.pa-favourites .pa-favourite').trigger('click')
    expect(readPreferences(state.saved()).favourites).toEqual([])
    expect(document.activeElement).toBe(view.get('.pa-project-toggle').element)
    expect(view.get('.pa-project-body').isVisible()).toBe(false)
  })

  it('retains malformed saved project collapse data without overwriting it', async () => {
    const saved = { version: 1, favourites: [], collapsedProjects: { unknown: true } }
    const state = setup([connection('work')], saved)
    state.query.mockResolvedValue(result('work', catalog(pipeline('CI'))))
    const view = state.open(); await flushPromises()
    expect(view.get('.pa-project-toggle').attributes('disabled')).toBeDefined()
    expect(view.get('[role="alert"]').text()).toContain('retained')
    expect(state.write).not.toHaveBeenCalled()
    expect(state.saved()).toEqual(saved)
  })

  it('omits the routine GitHub explanation from cached catalogue and details while retaining warnings', async () => {
    const state = setup([connection('personal')])
    const explanation = 'GitHub Actions exposes jobs and steps rather than stages. Progress counts completed steps, not elapsed execution time.'
    state.query.mockImplementation(async (id, _capability, params) => result(id, (params as { kind: string }).kind === 'catalog'
      ? { ...catalog(pipeline('CI')), notices: [explanation] }
      : { ...progress(), notices: [explanation, 'Additional jobs are omitted.'] }, 'stale'))
    const view = state.open(); await flushPromises()
    expect(view.find('.pa-notices').exists()).toBe(false)
    await view.get('.pa-progress-toggle').trigger('click'); await flushPromises()
    expect(view.text()).not.toContain('exposes jobs and steps')
    expect(view.text()).toContain('Additional jobs are omitted.')
  })

  it('keeps favourites independent across connections and persists and reorders them on reopen', async () => {
    const state = setup([connection('personal'), connection('work')])
    state.query.mockImplementation(async id => result(id, catalog(pipeline(id))))
    let view = state.open()
    await flushPromises()
    await view.get('[aria-label="Favourite personal"]').trigger('click')
    await view.get('[aria-label="Favourite work"]').trigger('click')
    expect(names(view, '.pa-favourites')).toEqual(['personal', 'work'])
    expect(readPreferences(state.saved()).favourites).toHaveLength(2)
    await view.get('.pa-arrange').trigger('click')
    await view.get('[aria-label="Move work up"]').trigger('click')
    expect(names(view, '.pa-favourites')).toEqual(['work', 'personal'])
    view.unmount()
    view = state.open()
    await flushPromises()
    expect(names(view, '.pa-favourites')).toEqual(['work', 'personal'])
    await view.get('[aria-label="Unfavourite personal"]').trigger('click')
    expect(names(view)).toEqual(['personal'])
    expect(names(view, '.pa-favourites')).toEqual(['work'])
  })

  it('retains stale catalogue and job progress on ordinary refresh failure', async () => {
    const state = setup([connection('personal')])
    state.query.mockImplementation(async (id, _capability, params, options) => {
      const data = (params as { kind: string }).kind === 'catalog' ? catalog(pipeline('CI', 'github', true)) : progress()
      if (!options?.refresh) return result(id, data)
      options.onStale?.(result(id, data, 'stale'))
      return { connectionId: id, status: 'error', error: 'Access temporarily unavailable.' }
    })
    const view = state.open()
    await flushPromises()
    await view.get('.pa-progress-toggle').trigger('click')
    await flushPromises()
    await view.get('.pa-refresh').trigger('click')
    await flushPromises()
    expect(names(view)).toEqual(['CI'])
    expect(view.text()).toContain('Access temporarily unavailable.')
    expect(view.text()).toContain('Saved status')
    expect(view.text()).toContain('Saved progress')
    expect(view.text()).toContain('Build app')
    expect(state.view.reportError).not.toHaveBeenCalled()
  })

  it('clears changed connection data and ignores late reads and disposes subscriptions and consumers', async () => {
    const original = connection('work')
    const state = setup([original])
    let finishOld: (value: QueryResult) => void = () => {}
    state.query.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve }))
    state.query.mockResolvedValueOnce(result('work', catalog(pipeline('Current'))))
    const view = state.open()
    const oldSignal = state.query.mock.calls[0]![3]!.signal!
    state.update([{ ...original, revision: 2 }])
    await flushPromises()
    expect(oldSignal.aborted).toBe(true)
    finishOld(result('work', catalog(pipeline('Old'))))
    await flushPromises()
    expect(names(view)).toEqual(['Current'])
    state.query.mockImplementationOnce(() => new Promise(() => {}))
    await view.get('.pa-progress-toggle').trigger('click')
    const detailSignal = state.query.mock.calls[2]![3]!.signal!
    view.unmount(); wrapper = undefined
    expect(detailSignal.aborted).toBe(true)
    expect(state.unsubscribe).toHaveBeenCalledOnce()
    expect(state.unsubscribeStorage).toHaveBeenCalledOnce()
  })

  it('rejects unsafe or mismatched remote data as recoverable errors', async () => {
    const state = setup([connection('work')])
    const bad = pipeline('Unsafe'); bad.url = 'javascript:alert(1)'
    state.query.mockResolvedValueOnce(result('work', catalog(bad)))
    const view = state.open()
    await flushPromises()
    expect(view.text()).toContain('unsupported pipeline format')
    expect(names(view)).toEqual([])
    state.query.mockResolvedValueOnce(result('work', catalog(pipeline('Safe'))))
    await view.get('.pa-refresh').trigger('click'); await flushPromises()
    state.query.mockResolvedValueOnce(result('work', { ...progress(), runId: '999' }))
    await view.get('.pa-progress-toggle').trigger('click'); await flushPromises()
    expect(view.text()).toContain('unsupported progress format')
    expect(view.find('[aria-label="Jobs"]').exists()).toBe(false)
    expect(state.view.reportError).not.toHaveBeenCalled()
  })

  it('retains unsupported saved formats without overwriting them and resumes after valid storage updates', async () => {
    const saved = { version: 9, favourites: ['retain-me'] }
    const state = setup([connection('work')], saved)
    state.query.mockResolvedValue(result('work', catalog(pipeline('CI'))))
    const view = state.open()
    await flushPromises()
    expect(view.get('[role="alert"]').text()).toContain('retained')
    expect(view.get('.pa-favourite').attributes('disabled')).toBeDefined()
    expect(state.write).not.toHaveBeenCalled()
    expect(state.saved()).toEqual(saved)
    state.updateStorage({ version: 1, favourites: [] })
    await flushPromises()
    await view.get('.pa-favourite').trigger('click')
    expect(readPreferences(state.saved()).favourites[0]?.pipeline.name).toBe('CI')
  })

  it('shows saved favourites outside discovery but hides snapshots after connection revision changes', async () => {
    const account = connection('work')
    const saved = json({ version: 1, favourites: [{ connectionId: account.id, sourceId: account.sourceId, connectionRevision: 1, pipeline: pipeline('Saved') }] })
    const state = setup([account], saved)
    state.query.mockResolvedValue(result('work', { ...catalog(pipeline('ignored')), pipelines: [] }))
    const view = state.open(); await flushPromises()
    expect(names(view, '.pa-favourites')).toEqual(['Saved'])
    expect(view.text()).toContain('Saved status')
    state.update([{ ...account, revision: 2 }]); await flushPromises()
    expect(names(view, '.pa-favourites')).toEqual([])
    expect(readPreferences(state.saved()).favourites[0]?.pipeline.name).toBe('Saved')
  })

  it('keeps focus visible when favouriting into a collapsed section and remembers section state', async () => {
    attached = document.createElement('div'); document.body.append(attached)
    const state = setup([connection('work')])
    state.query.mockResolvedValue(result('work', catalog(pipeline('CI'))))
    const view = state.open(attached); await flushPromises()
    const favourites = view.findAll('.pa-section-toggle')[0]!
    await favourites.trigger('click')
    const star = view.get<HTMLButtonElement>('.pa-favourite'); star.element.focus()
    await star.trigger('click')
    expect(document.activeElement).toBe(favourites.element)
    expect(readPreferences(state.saved()).collapsed).toEqual({ favourites: true, pipelines: false })
  })

  it('uses the host refresh action and clears it when disposed', async () => {
    const state = setup([connection('work')], undefined, true)
    state.query.mockResolvedValue(result('work', catalog(pipeline('CI'))))
    const view = state.open(); await flushPromises()
    expect(view.find('.pa-refresh').exists()).toBe(false)
    const actions = vi.mocked(state.view.setPanelActions!).mock.calls.at(-1)![0]
    expect(actions[0]).toMatchObject({ id: 'refresh', icon: 'refresh', disabled: false })
    await actions[0]!.onClick(); await flushPromises()
    expect(state.query.mock.calls[1]![3]?.refresh).toBe(true)
    view.unmount(); wrapper = undefined
    expect(state.view.setPanelActions).toHaveBeenLastCalledWith([])
  })
})
