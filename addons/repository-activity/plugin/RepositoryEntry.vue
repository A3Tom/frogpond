<script setup lang="ts">
import { computed } from 'vue'
import { safeRemoteUrl, type ActivityKind, type ActivityRepository } from '../shared/activity'

const props = defineProps<{
  repository: ActivityRepository
  kind: ActivityKind
  connectionName: string
  observedAt: number
  favourite: boolean
  stale: boolean
  favouritingDisabled?: boolean
}>()
const emit = defineEmits<{ toggleFavourite: [] }>()

const parent = computed(() => {
  const segments = props.repository.fullName.replaceAll('\\', '/').split('/').filter(Boolean)
  return segments.length > 1 ? segments.slice(0, -1).join(' / ') : props.connectionName
})
const remote = computed(() => safeRemoteUrl(props.repository.remoteUrl))
const provider = computed(() => {
  if (!remote.value) return 'generic'
  const host = new URL(remote.value).hostname.toLowerCase().replace(/\.$/, '')
  if (host === 'github.com' || host === 'www.github.com') return 'github'
  if (host === 'dev.azure.com' || host.endsWith('.visualstudio.com')) return 'devops'
  return 'generic'
})
const remoteLabel = computed(() => provider.value === 'github' ? `Open ${props.repository.name} on GitHub`
  : provider.value === 'devops' ? `Open ${props.repository.name} on Azure DevOps` : `Open remote for ${props.repository.name}`)
const editor = computed(() => {
  const path = props.repository.localPath
  if (props.kind !== 'local' || !path) return null
  // VS Code's project URL uses an absolute path and a trailing slash. Encode
  // each segment so names containing spaces, #, ?, or % stay part of the path.
  const absolute = path.startsWith('/') ? path
    : /^[a-z]:[\\/]/i.test(path) ? `/${path.replaceAll('\\', '/')}`
    : /^\\\\(?![?.][\\/])[^\\/]+[\\/][^\\/]+/.test(path) ? path.replaceAll('\\', '/') : null
  if (!absolute) return null
  try {
    // Request a new window for unopened projects. VS Code first checks whether
    // this folder already has a window and focuses that one when it does.
    return `vscode://file${absolute.split('/').map(encodeURIComponent).join('/').replace(/\/$/, '')}/?windowId=_blank`
  } catch { return null }
})
const editorLabel = computed(() => `Open ${props.repository.name} in VS Code`)
const favouriteLabel = computed(() => `${props.favourite ? 'Unfavourite' : 'Favourite'} ${props.repository.name}`)
const activityTime = computed(() => {
  const timestamp = props.repository.lastActivityAt
  if (!timestamp) return '—'
  const elapsed = Math.max(0, props.observedAt - Date.parse(timestamp))
  if (elapsed < 60_000) return 'Just now'
  if (elapsed < 3_600_000) {
    const minutes = Math.floor(elapsed / 60_000)
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
  }
  if (elapsed < 86_400_000) {
    const hours = Math.floor(elapsed / 3_600_000)
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`
  }
  return new Date(timestamp).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
})
const fullTime = computed(() => props.repository.lastActivityAt
  ? new Date(props.repository.lastActivityAt).toLocaleString()
  : 'Activity time unavailable')
</script>

<template>
  <div class="ra-entry">
    <div class="ra-entry-actions">
      <component :is="editor ? 'a' : 'span'" class="ra-entry-icon" :class="`ra-entry-icon--${kind}`" :href="editor ?? undefined" :aria-label="editor ? editorLabel : undefined" :title="editor ? editorLabel : undefined" :aria-hidden="editor ? undefined : true" :draggable="false">
        <svg v-if="kind === 'local'" aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h4l1.5 2H16A1.5 1.5 0 0 1 17.5 7.5v7A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5v-9Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" /></svg>
        <svg v-else aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="M6.5 3H16v14H6.5A2.5 2.5 0 0 1 4 14.5v-9A2.5 2.5 0 0 1 6.5 3Zm0 0v10H16M8.5 6h4M8.5 9h3" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </component>
      <a v-if="remote" class="ra-remote" :class="`ra-remote--${provider}`" :href="remote" :aria-label="remoteLabel" :title="remoteLabel" target="_blank" rel="noopener noreferrer" :draggable="false">
        <!-- Brand glyphs: Simple Icons, CC0-1.0. github.svg v13.0.0; azuredevops.svg v12.0.0. -->
        <svg v-if="provider === 'github'" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" /></svg>
        <svg v-else-if="provider === 'devops'" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M0 8.877L2.247 5.91l8.405-3.416V.022l7.37 5.393L2.966 8.338v8.225L0 15.707zm24-4.45v14.651l-5.753 4.9-9.303-3.057v3.056l-5.978-7.416 15.057 1.798V5.415z" /></svg>
        <svg v-else aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="M11 3.5h5.5V9M16 4l-8 8M8 4H5a1.5 1.5 0 0 0-1.5 1.5V15A1.5 1.5 0 0 0 5 16.5h9.5A1.5 1.5 0 0 0 16 15v-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </a>
    </div>
    <span class="ra-parent" :title="parent">{{ parent }}</span>
    <time v-if="repository.lastActivityAt" class="ra-entry-time" :datetime="repository.lastActivityAt" :title="fullTime">{{ activityTime }}</time>
    <span v-else class="ra-entry-time" :title="fullTime" aria-label="Activity time unavailable">{{ activityTime }}</span>

    <a v-if="editor" class="fp-link ra-name" :href="editor" :aria-label="editorLabel" :title="editorLabel" :draggable="false">{{ repository.name }}</a>
    <a v-else-if="remote" class="fp-link ra-name" :href="remote" :title="repository.name" target="_blank" rel="noopener noreferrer" :draggable="false">{{ repository.name }}</a>
    <strong v-else class="ra-name" :title="repository.name">{{ repository.name }}</strong>
    <button class="ra-favourite" type="button" :aria-label="favouriteLabel" :title="favouriteLabel" :aria-pressed="favourite" :disabled="favouritingDisabled" @click="emit('toggleFavourite')">
      <svg aria-hidden="true" viewBox="0 0 20 20" :fill="favourite ? 'currentColor' : 'none'"><path d="m10 2 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.6-4.8 2.6.9-5.4-3.9-3.8 5.4-.8L10 2Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" /></svg>
    </button>

    <div v-if="repository.branch || repository.dirty || stale" class="ra-entry-details">
      <span v-if="repository.branch" class="ra-branch" :title="`Branch: ${repository.branch}`">{{ repository.branch }}</span>
      <span v-if="repository.dirty" class="ra-dirty">Uncommitted changes</span>
      <span v-if="stale" class="ra-stale">Saved activity</span>
    </div>
  </div>
</template>

<style>
[data-plugin="repository.activity"] .ra-entry { display: grid; grid-template-columns: 24px minmax(0, 1fr) auto; column-gap: 8px; align-items: center; min-width: 0; }
[data-plugin="repository.activity"] .ra-entry-actions { grid-column: 1; grid-row: 1 / 4; display: flex; flex-direction: column; align-items: center; align-self: start; gap: 2px; padding-top: 4px; }
[data-plugin="repository.activity"] .ra-entry-icon, [data-plugin="repository.activity"] .ra-remote { display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 5px; color: var(--fp-muted, var(--muted)); }
[data-plugin="repository.activity"] .ra-entry a.ra-entry-icon:hover, [data-plugin="repository.activity"] .ra-remote:hover { color: inherit; background: #ffffff0a; }
[data-plugin="repository.activity"] .ra-entry a.ra-entry-icon:focus-visible, [data-plugin="repository.activity"] .ra-remote:focus-visible { outline: 2px solid var(--fp-accent, var(--accent)); outline-offset: 2px; }
[data-plugin="repository.activity"] .ra-entry-icon svg { width: 21px; height: 21px; }
[data-plugin="repository.activity"] .ra-remote svg { width: 15px; height: 15px; }
[data-plugin="repository.activity"] .ra-parent { grid-column: 2; grid-row: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fp-muted, var(--muted)); font-size: 10px; line-height: 1.7; }
[data-plugin="repository.activity"] .ra-entry-time { grid-column: 3; grid-row: 1; justify-self: end; color: var(--fp-muted, var(--muted)); font-size: 10px; line-height: 1.7; white-space: nowrap; }
[data-plugin="repository.activity"] .ra-entry .ra-name { grid-column: 2; grid-row: 2; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: inherit; font-size: 13px; font-weight: 550; line-height: 1.7; }
[data-plugin="repository.activity"] .ra-favourite { grid-column: 3; grid-row: 2; justify-self: end; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 4px; border: 0; border-radius: 5px; color: var(--fp-muted, var(--muted)); background: transparent; cursor: pointer; }
[data-plugin="repository.activity"] .ra-favourite svg { width: 15px; height: 15px; }
[data-plugin="repository.activity"] .ra-favourite:hover { color: #e7d5a7; background: #ffffff0a; }
[data-plugin="repository.activity"] .ra-favourite[aria-pressed="true"] { color: #e7d5a7; }
[data-plugin="repository.activity"] .ra-favourite:disabled { opacity: .4; cursor: default; }
[data-plugin="repository.activity"] .ra-favourite:focus-visible { outline: 2px solid var(--fp-accent, var(--accent)); outline-offset: 2px; }
[data-plugin="repository.activity"] .ra-entry-details { grid-column: 2 / -1; grid-row: 3; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 9px; min-width: 0; color: var(--fp-muted, var(--muted)); font-size: 10px; line-height: 1.7; }
[data-plugin="repository.activity"] .ra-entry .ra-branch { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-plugin="repository.activity"] .ra-entry .ra-dirty { margin: 0; padding: 0; border: 0; border-radius: 0; color: #e8d4aa; background: transparent; }
[data-plugin="repository.activity"] .ra-entry .ra-stale { margin: 0; color: #decdae; font-size: inherit; }
</style>
