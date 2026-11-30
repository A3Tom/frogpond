import { isRecord } from '../shared/activity'
import { isPipeline, isPipelineSourceId, pipelineSourceKinds, type Pipeline, type PipelineSourceId } from '../shared/pipelines'

export interface Favourite {
  connectionId: string
  sourceId: PipelineSourceId
  connectionRevision: number
  pipeline: Pipeline
}
export type PipelineSection = 'favourites' | 'pipelines'
export interface PipelinePreferences {
  version: 1
  favourites: Favourite[]
  collapsed?: Record<PipelineSection, boolean>
  collapsedProjects?: string[]
}
export function favouriteKey(connectionId: string, pipelineId: string): string { return JSON.stringify([connectionId, pipelineId]) }
export function projectKey(connectionId: string, scope: string): string { return JSON.stringify([connectionId, scope.toLowerCase()]) }
const unsupported = 'Your saved pipeline preferences use an unsupported format. Your data has been retained.'

export function readPreferences(value: unknown): PipelinePreferences {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.favourites)) throw new Error(unsupported)
  let collapsed: PipelinePreferences['collapsed']
  if (value.collapsed !== undefined) {
    if (!isRecord(value.collapsed) || typeof value.collapsed.favourites !== 'boolean' || typeof value.collapsed.pipelines !== 'boolean') throw new Error(unsupported)
    collapsed = { favourites: value.collapsed.favourites, pipelines: value.collapsed.pipelines }
  }
  let collapsedProjects: string[] | undefined
  if (value.collapsedProjects !== undefined) {
    if (!Array.isArray(value.collapsedProjects) || !value.collapsedProjects.every(key => typeof key === 'string' && key.length > 0) || new Set(value.collapsedProjects).size !== value.collapsedProjects.length) throw new Error(unsupported)
    collapsedProjects = [...value.collapsedProjects]
  }
  const keys = new Set<string>()
  const favourites = value.favourites.map((item: unknown): Favourite => {
    if (!isRecord(item) || typeof item.connectionId !== 'string' || !item.connectionId || !isPipelineSourceId(item.sourceId) || typeof item.connectionRevision !== 'number' || !Number.isSafeInteger(item.connectionRevision) || item.connectionRevision < 0 || !isPipeline(item.pipeline, pipelineSourceKinds[item.sourceId])) throw new Error(unsupported)
    const key = favouriteKey(item.connectionId, item.pipeline.id)
    if (keys.has(key)) throw new Error(unsupported)
    keys.add(key)
    return {
      connectionId: item.connectionId, sourceId: item.sourceId, connectionRevision: item.connectionRevision,
      pipeline: JSON.parse(JSON.stringify(item.pipeline)) as Pipeline,
    }
  })
  return { version: 1, favourites, ...(collapsed ? { collapsed } : {}), ...(collapsedProjects ? { collapsedProjects } : {}) }
}

/** Reorder against the complete saved list so hidden source favourites keep their places. */
export function moveFavourite(favourites: Favourite[], key: string, targetKey: string): Favourite[] {
  const index = favourites.findIndex(item => favouriteKey(item.connectionId, item.pipeline.id) === key)
  const target = favourites.findIndex(item => favouriteKey(item.connectionId, item.pipeline.id) === targetKey)
  if (index < 0 || target < 0 || index === target) return favourites
  const next = [...favourites]
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved!)
  return next
}
