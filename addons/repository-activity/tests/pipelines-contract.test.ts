import { describe, expect, it } from 'vitest'
import { parsePipelineCatalog, parsePipelineDetails, validatePipelineQuery, type PipelineCatalog, type PipelineDetails } from '../shared/pipelines'

const catalog = (): PipelineCatalog => ({
  version: 1, kind: 'github', scannedAt: '2026-11-30T12:00:00Z', notices: [],
  pipelines: [{ id: '10:20', providerId: '20', scope: 'team/project', name: 'CI', group: 'team/project', url: 'https://github.com/team/project/actions/workflows/20',
    runs: [{ id: '30', name: '#30', status: 'running', url: 'https://github.com/team/project/actions/runs/30', branch: 'main', startedAt: '2026-11-30T11:58:00Z', finishedAt: null, updatedAt: null }],
  }],
})
const details = (): PipelineDetails => ({
  version: 1, kind: 'azure', pipelineId: '20', runId: '30', notices: [],
  stages: [{ id: 'build', name: 'Build', status: 'running' }],
  jobs: [{ id: 'job', name: 'Tests', status: 'running', stageId: 'build', progress: 50, steps: [
    { id: '1', name: 'Checkout', status: 'succeeded' }, { id: '2', name: 'Test', status: 'running' },
  ] }],
})

describe('pipelines JSON boundary', () => {
  it('accepts only documented catalog and run queries', () => {
    expect(validatePipelineQuery('pipelines', { kind: 'catalog' })).toEqual({ kind: 'catalog' })
    const run = { kind: 'run', scope: 'team/project', pipelineId: '20', runId: '30' }
    expect(validatePipelineQuery('pipelines', run)).toEqual(run)
    for (const params of [{}, { ...run, runId: '../logs' }, { ...run, pipelineId: 20 }, { kind: 'catalog', token: 'secret' }]) {
      expect(() => validatePipelineQuery('pipelines', params)).toThrow('Unsupported')
    }
    expect(() => validatePipelineQuery('repository-activity', { kind: 'catalog' })).toThrow('Unsupported')
  })

  it('accepts catalog summaries and real stage/job/step progress', () => {
    expect(parsePipelineCatalog(JSON.parse(JSON.stringify(catalog())))).toEqual(catalog())
    expect(parsePipelineDetails(JSON.parse(JSON.stringify(details())))).toEqual(details())
  })

  it('rejects unsafe and wrong-provider links before rendering', () => {
    for (const url of ['javascript:alert(1)', 'https://user:secret@github.com/team/project', 'https://github.com.evil.invalid/team/project', 'https://dev.azure.com/team/project']) {
      const value = catalog()
      value.pipelines[0]!.runs[0]!.url = url
      expect(() => parsePipelineCatalog(value)).toThrow('Unsupported')
    }
  })

  it('rejects duplicate identities, bad dates and unknown status fields', () => {
    const duplicatePipeline = catalog()
    duplicatePipeline.pipelines.push(duplicatePipeline.pipelines[0]!)
    expect(() => parsePipelineCatalog(duplicatePipeline)).toThrow('Unsupported')
    const duplicateRun = catalog()
    duplicateRun.pipelines[0]!.runs.push(duplicateRun.pipelines[0]!.runs[0]!)
    expect(() => parsePipelineCatalog(duplicateRun)).toThrow('Unsupported')
    const invalidDate = catalog()
    invalidDate.pipelines[0]!.runs[0]!.startedAt = 'yesterday'
    expect(() => parsePipelineCatalog(invalidDate)).toThrow('Unsupported')
    const invalidStatus = catalog()
    Object.assign(invalidStatus.pipelines[0]!.runs[0]!, { status: 42 })
    expect(() => parsePipelineCatalog(invalidStatus)).toThrow('Unsupported')
  })

  it('rejects invalid progress and duplicate steps while allowing unknown provider state', () => {
    for (const progress of [-1, 101, NaN, Infinity, '50']) {
      const value = details()
      Object.assign(value.jobs[0]!, { progress })
      expect(() => parsePipelineDetails(value)).toThrow('Unsupported')
    }
    const duplicate = details()
    duplicate.jobs[0]!.steps.push(duplicate.jobs[0]!.steps[0]!)
    expect(() => parsePipelineDetails(duplicate)).toThrow('Unsupported')
    const unknown = details()
    unknown.jobs[0]!.status = 'unknown'
    unknown.jobs[0]!.progress = null
    expect(parsePipelineDetails(unknown)).toEqual(unknown)
  })

  it('rejects unsupported response versions', () => {
    expect(() => parsePipelineCatalog({ ...catalog(), version: 2 })).toThrow('Unsupported')
    expect(() => parsePipelineDetails({ ...details(), version: 2 })).toThrow('Unsupported')
  })
})
