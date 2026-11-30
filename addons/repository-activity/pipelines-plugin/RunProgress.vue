<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import type { PluginContext, QueryResult, SafeConnection, ViewContext } from '../../../src/plugins/sdk'
import { isFinishedStatus, parsePipelineDetails, pipelineSourceKinds, type Pipeline, type PipelineDetails, type PipelineJob, type PipelineRun, type PipelineSourceId } from '../shared/pipelines'
import { formatTime, statusLabel } from './status'
import { visibleNotices } from './notices'

const props = defineProps<{
  context: PluginContext; view: ViewContext; connection: SafeConnection & { sourceId: PipelineSourceId }
  pipeline: Pipeline; run: PipelineRun; refreshEpoch: number; saved: boolean
}>()
const expanded = ref(false)
const loading = ref(false)
const error = ref('')
const result = ref<QueryResult>()
const details = ref<PipelineDetails>()
const progressId = useId()
let controller: AbortController | undefined
let generation = 0
const stale = computed(() => props.saved || Boolean(error.value) || result.value?.status !== 'fresh')
const finishedJobs = computed(() => details.value?.jobs.filter(job => isFinishedStatus(job.status)).length ?? 0)
const runTime = computed(() => props.run.finishedAt ?? props.run.startedAt ?? props.run.updatedAt)
function stepsFinished(job: PipelineJob): number { return job.steps.filter(step => isFinishedStatus(step.status)).length }
function percentage(job: PipelineJob): number | undefined { return job.progress ?? (job.steps.length ? Math.round(stepsFinished(job) / job.steps.length * 100) : undefined) }
function currentSteps(job: PipelineJob): string { return job.steps.filter(step => step.status === 'running' || step.status === 'waiting').map(step => step.name).join(', ') }
function accept(next: QueryResult) {
  result.value = next
  let nextError = next.error ?? ''
  if (next.data !== undefined) {
    try {
      const parsed = parsePipelineDetails(next.data)
      if (parsed.kind !== pipelineSourceKinds[props.connection.sourceId] || parsed.pipelineId !== props.pipeline.providerId || parsed.runId !== props.run.id) throw new Error()
      details.value = parsed
    } catch { nextError = 'This connection returned an unsupported progress format. Refresh to try again.' }
  } else if (!nextError) nextError = 'No job progress was returned. Refresh to try again.'
  error.value = nextError
}
async function load(refresh = false) {
  if (props.view.signal.aborted || props.context.signal.aborted) return
  controller?.abort()
  controller = new AbortController()
  const signal = AbortSignal.any([props.view.signal, props.context.signal, controller.signal])
  const run = ++generation
  loading.value = true
  try {
    const next = await props.context.query(props.connection.id, 'pipelines', {
      kind: 'run', scope: props.pipeline.scope, pipelineId: props.pipeline.providerId, runId: props.run.id,
    }, { signal, refresh, seenAt: result.value?.fetchedAt, onStale: cached => { if (!signal.aborted && run === generation) accept(cached) } })
    if (!signal.aborted && run === generation) accept(next)
  } catch {
    if (!signal.aborted && run === generation) error.value = 'Job progress could not be read. Refresh to try again.'
  } finally { if (!signal.aborted && run === generation) loading.value = false }
}
function toggle() {
  expanded.value = !expanded.value
  if (expanded.value && !details.value && !loading.value) void load()
}
watch(() => props.refreshEpoch, () => { if (expanded.value) void load(true) })
onBeforeUnmount(() => { generation++; controller?.abort() })
</script>

<template>
  <div class="pa-run">
    <div class="pa-run-heading">
      <a class="fp-link pa-run-name" :href="run.url" :title="run.name" target="_blank" rel="noopener noreferrer">{{ run.name }}</a>
      <span class="pa-status" :class="`pa-status--${run.status}`">{{ statusLabel[run.status] }}</span>
      <button class="pa-progress-toggle" type="button" :aria-expanded="expanded" :aria-controls="`pa-progress-${progressId}`" :aria-label="`${expanded ? 'Hide' : 'Show'} details for ${run.name}`" @click="toggle">
        <span aria-hidden="true">{{ expanded ? '▾' : '▸' }}</span> Details
      </button>
    </div>
    <div v-if="expanded" :id="`pa-progress-${progressId}`" class="pa-progress" :aria-busy="loading">
      <div class="pa-run-meta fp-muted">
        <span v-if="run.branch" class="pa-branch" :title="`Branch: ${run.branch}`">{{ run.branch }}</span>
        <time v-if="runTime" :datetime="runTime" :title="formatTime(runTime)">{{ run.finishedAt ? 'Finished' : run.startedAt ? 'Started' : 'Updated' }} {{ formatTime(runTime) }}</time>
      </div>
      <p v-if="loading" class="fp-muted" role="status">{{ details ? 'Refreshing progress…' : 'Loading progress…' }}</p>
      <div v-if="error" class="pa-error" role="alert"><p>{{ error }}</p><button class="fp-button" type="button" :disabled="loading" @click="load(true)">Retry progress</button></div>
      <template v-if="details">
        <p class="pa-progress-summary fp-muted">{{ finishedJobs }} of {{ details.jobs.length }} jobs finished<span v-if="stale"> · Saved progress</span><span v-if="result?.fetchedAt"> · Checked {{ formatTime(new Date(result.fetchedAt).toISOString()) }}</span></p>
        <ul v-if="details.stages.length" class="pa-stages fp-list" aria-label="Stages">
          <li v-for="stage in details.stages" :key="stage.id"><strong>{{ stage.name }}</strong><span class="pa-status" :class="`pa-status--${stage.status}`">{{ statusLabel[stage.status] }}</span></li>
        </ul>
        <ul v-if="details.jobs.length" class="pa-jobs fp-list" aria-label="Jobs">
          <li v-for="job in details.jobs" :key="job.id" class="pa-job">
            <div class="pa-job-heading"><strong>{{ job.name }}</strong><span class="pa-status" :class="`pa-status--${job.status}`">{{ statusLabel[job.status] }}</span></div>
            <p v-if="job.stageId" class="fp-muted pa-job-stage">{{ details.stages.find(stage => stage.id === job.stageId)?.name }}</p>
            <div v-if="percentage(job) !== undefined" class="pa-job-progress"><progress :value="percentage(job)" max="100" :aria-label="`${job.name} progress`" /><span>{{ job.steps.length ? `${stepsFinished(job)} of ${job.steps.length} steps finished` : `${percentage(job)}%` }}</span></div>
            <p v-if="currentSteps(job)" class="pa-current-step">{{ currentSteps(job) }}</p>
            <details v-if="job.steps.length" class="pa-steps"><summary>Steps</summary><ol class="fp-list"><li v-for="step in job.steps" :key="step.id"><span>{{ step.name }}</span><span class="pa-status" :class="`pa-status--${step.status}`">{{ statusLabel[step.status] }}</span></li></ol></details>
          </li>
        </ul>
        <p v-else class="fp-muted">Job details are not available for this run yet.</p>
        <p v-for="notice in visibleNotices(details.notices, details.kind)" :key="notice" class="pa-notice fp-muted">{{ notice }}</p>
      </template>
    </div>
  </div>
</template>
