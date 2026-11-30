import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Json, PluginContext, SafeConnection, ViewContext } from '../../../src/plugins/sdk'
import type { Pipeline, PipelineDetails, PipelineRun, PipelineSourceId } from '../shared/pipelines'
import PipelineEntry from './PipelineEntry.vue'
import { formatTime } from './status'

let wrapper: VueWrapper | undefined
afterEach(() => { wrapper?.unmount(); wrapper = undefined })
const connection: SafeConnection & { sourceId: PipelineSourceId } = { id: 'personal', sourceId: 'github.repositories', name: 'Personal account', revision: 1, status: 'connected' }
const observedAt = Date.parse('2026-11-30T10:15:00Z')
function run(overrides: Partial<PipelineRun> = {}): PipelineRun {
  return { id: '20', name: 'Publish #20', url: 'https://github.com/team/project/actions/runs/20', status: 'succeeded', branch: 'main', startedAt: '2026-11-30T10:00:00Z', finishedAt: '2026-11-30T10:10:00Z', updatedAt: '2026-11-30T10:10:00Z', ...overrides }
}
function open(runs: PipelineRun[] = [run()], stale = false) {
  const signal = new AbortController().signal
  const details: PipelineDetails = {
    version: 1, kind: 'github', pipelineId: '10', runId: '20', stages: [], jobs: [],
    notices: ['GitHub Actions exposes jobs and steps rather than stages. Progress counts completed steps, not elapsed execution time.', 'Some jobs could not be read.'],
  }
  const query = vi.fn<PluginContext['query']>().mockResolvedValue({ connectionId: connection.id, status: 'fresh', data: JSON.parse(JSON.stringify(details)) as Json })
  const context: PluginContext = {
    id: 'pipeline.activity', signal,
    storage: { read: fallback => fallback, write: vi.fn(), subscribe: () => () => {} },
    connections: { list: () => [connection], subscribe: () => () => {} }, query, openPanel: vi.fn(), reportError: vi.fn(),
  }
  const view: ViewContext = { kind: 'panel', signal, reportError: vi.fn() }
  const pipeline: Pipeline = { id: '1:10', providerId: '10', scope: 'team/project', name: 'Publish', group: 'team/project', url: 'https://github.com/team/project/actions', runs }
  wrapper = mount(PipelineEntry, { props: { context, view, connection, pipeline, favourite: false, stale, favouritingDisabled: false, refreshEpoch: 0, observedAt } })
  return { card: wrapper, query }
}

describe('Pipeline cards', () => {
  it('places distinct branches beside repository context and keeps the favourite on the pipeline', async () => {
    const { card } = open([run(), run({ id: '21', branch: 'feature/preview' }), run({ id: '22', branch: 'main' })])
    const context = card.get('.pa-entry-context')
    expect(context.get('.pa-group').text()).toBe('team/project')
    expect(context.findAll('.pa-branch').map(branch => branch.text())).toEqual(['main', 'feature/preview'])
    expect(context.get('.pa-branch').attributes('title')).toBe('Branch: main')
    expect(card.find('.pa-connection').exists()).toBe(false)
    expect(card.text()).not.toContain('Personal account')
    expect(card.text()).not.toContain('GitHub')
    await card.get('[aria-label="Favourite Publish"]').trigger('click')
    expect(card.emitted('toggleFavourite')).toHaveLength(1)
  })

  it('shows relative latest activity even when an older run is still active', () => {
    const { card } = open([run({ id: '19', status: 'running', branch: 'old-branch', finishedAt: null, updatedAt: '2026-11-30T09:00:00Z' }), run()])
    expect(card.get('.pa-entry-time').text()).toBe('5 minutes')
    expect(card.get('.pa-entry-time').attributes()).toMatchObject({ datetime: '2026-11-30T10:10:00Z', title: formatTime('2026-11-30T10:10:00Z') })
    expect(card.findAll('.pa-status')[0]?.text()).toBe('Running')
    expect(card.find('.pa-run-meta').exists()).toBe(false)
    expect(card.text()).not.toContain('Finished')
  })

  it('loads details on demand and puts the finished timestamp and per-run branch inside them', async () => {
    const { card, query } = open()
    expect(query).not.toHaveBeenCalled()
    const toggle = card.get('[aria-label="Show details for Publish #20"]')
    expect(toggle.text()).toBe('▸ Details')
    expect(card.find('.pa-progress').exists()).toBe(false)
    await toggle.trigger('click')
    await flushPromises()
    expect(query).toHaveBeenCalledTimes(1)
    const details = card.get('.pa-progress')
    expect(details.get('.pa-run-meta .pa-branch').text()).toBe('main')
    expect(details.get('time').text()).toBe(`Finished ${formatTime('2026-11-30T10:10:00Z')}`)
    expect(details.get('time').attributes('datetime')).toBe('2026-11-30T10:10:00Z')
    expect(details.text()).not.toContain('GitHub Actions exposes jobs and steps')
    expect(details.text()).toContain('Some jobs could not be read.')
    await card.get('[aria-label="Hide details for Publish #20"]').trigger('click')
    expect(card.text()).not.toContain('Finished')
    expect(card.find('.pa-progress').exists()).toBe(false)
  })

  it('retains an unobtrusive saved-status signal and handles pipelines without activity', () => {
    const { card } = open([], true)
    expect(card.get('.pa-entry-time').text()).toBe('—')
    expect(card.get('.pa-entry-time').attributes('aria-label')).toBe('Activity time unavailable')
    expect(card.find('.pa-branch').exists()).toBe(false)
    expect(card.text()).toContain('Saved status')
    expect(card.text()).toContain('No runs have been reported.')
  })
})
