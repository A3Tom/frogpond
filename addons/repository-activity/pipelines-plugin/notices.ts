import type { PipelineKind } from '../shared/pipelines'

const githubProgressExplanations = new Set([
  'GitHub Actions exposes jobs and steps rather than stages. Progress counts completed steps, not elapsed execution time.',
  'GitHub exposes jobs and steps rather than stages.',
])

/** Keep actionable provider notices while omitting routine progress explanations, including cached results. */
export function visibleNotices(notices: string[], kind: PipelineKind): string[] {
  return kind === 'github' ? notices.filter(notice => !githubProgressExplanations.has(notice)) : notices
}
