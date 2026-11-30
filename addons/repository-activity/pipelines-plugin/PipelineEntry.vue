<script setup lang="ts">
import { computed } from 'vue'
import type { PluginContext, SafeConnection, ViewContext } from '../../../src/plugins/sdk'
import { isActiveStatus, type Pipeline, type PipelineSourceId } from '../shared/pipelines'
import RunProgress from './RunProgress.vue'
import { formatRelativeTime, formatTime } from './status'

const props = defineProps<{
  context: PluginContext; view: ViewContext; connection: SafeConnection & { sourceId: PipelineSourceId }
  pipeline: Pipeline; favourite: boolean; stale: boolean; favouritingDisabled: boolean; refreshEpoch: number
  observedAt?: number
}>()
const emit = defineEmits<{ toggleFavourite: [] }>()
const runs = computed(() => [...props.pipeline.runs].sort((left, right) => Number(isActiveStatus(right.status)) - Number(isActiveStatus(left.status)) || (Date.parse(right.updatedAt ?? right.startedAt ?? right.finishedAt ?? '') || 0) - (Date.parse(left.updatedAt ?? left.startedAt ?? left.finishedAt ?? '') || 0) || right.id.localeCompare(left.id)))
const branches = computed(() => [...new Set(runs.value.flatMap(run => run.branch ? [run.branch] : []))])
const activityTime = computed(() => props.pipeline.runs.map(run => run.updatedAt ?? run.finishedAt ?? run.startedAt).filter((value): value is string => value !== null).sort((left, right) => Date.parse(right) - Date.parse(left))[0] ?? null)
const relativeTime = computed(() => formatRelativeTime(activityTime.value, props.observedAt ?? Date.now()))
</script>

<template>
  <div class="pa-entry">
    <div class="pa-entry-top">
      <div class="pa-entry-context"><span class="pa-group fp-muted" :title="pipeline.group">{{ pipeline.group }}</span><span v-for="branch in branches" :key="branch" class="pa-branch" :title="`Branch: ${branch}`">{{ branch }}</span></div>
      <time v-if="activityTime" class="pa-entry-time fp-muted" :datetime="activityTime" :title="formatTime(activityTime)">{{ relativeTime }}</time>
      <span v-else class="pa-entry-time fp-muted" title="Activity time unavailable" aria-label="Activity time unavailable">{{ relativeTime }}</span>
    </div>
    <div class="pa-entry-heading">
      <a class="fp-link pa-name" :href="pipeline.url" target="_blank" rel="noopener noreferrer">{{ pipeline.name }}</a>
      <button class="pa-favourite" type="button" :aria-label="`${favourite ? 'Unfavourite' : 'Favourite'} ${pipeline.name}`" :title="`${favourite ? 'Unfavourite' : 'Favourite'} ${pipeline.name}`" :aria-pressed="favourite" :disabled="favouritingDisabled" @click="emit('toggleFavourite')"><svg aria-hidden="true" viewBox="0 0 20 20" :fill="favourite ? 'currentColor' : 'none'"><path d="m10 2 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.6-4.8 2.6.9-5.4-3.9-3.8 5.4-.8L10 2Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" /></svg></button>
    </div>
    <p v-if="stale" class="pa-stale fp-muted">Saved status</p>
    <RunProgress v-for="run in runs" :key="`${connection.revision}:${run.id}`" :context="context" :view="view" :connection="connection" :pipeline="pipeline" :run="run" :refresh-epoch="refreshEpoch" :saved="stale" />
    <p v-if="!runs.length" class="pa-no-runs fp-muted">No runs have been reported.</p>
  </div>
</template>
