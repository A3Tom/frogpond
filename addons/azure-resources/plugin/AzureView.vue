<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { PluginContext, ViewContext } from '../../../src/plugins/sdk'
import { azurePortalUrl, buildAzureHierarchy, type AzureResourceNode } from '../shared/inventory'
import AzureTree, { type AzureTreeNode } from './AzureTree.vue'
import type { AzureInventory, AzureInventorySnapshot } from './inventory'

const props = defineProps<{ context: PluginContext; view: ViewContext; inventory: AzureInventory }>()
const snapshot = shallowRef<AzureInventorySnapshot>({ connections: [] })
const expanded = ref(new Set<string>())
const loading = ref(false)
const readError = ref('')
let controller: AbortController | undefined

const canRefresh = computed(() => snapshot.value.connections.some(({ connection }) => connection.status === 'connected'))
const hasInventory = computed(() => snapshot.value.connections.some(result => !!result.inventory))
const sections = computed(() => snapshot.value.connections.map(result => {
  const catalog = result.inventory
  if (!catalog || result.connection.status !== 'connected') return { ...result, nodes: [], notices: [] }
  const notices = new Set<string>()
  const noticesBySubscription = new Map<string, Set<string>>()
  for (const issue of catalog.issues) {
    if (!issue.subscriptionIds.length) notices.add(issue.message)
    for (const subscriptionId of issue.subscriptionIds) {
      const key = subscriptionId.toLowerCase()
      const messages = noticesBySubscription.get(key) ?? new Set<string>()
      messages.add(issue.message)
      noticesBySubscription.set(key, messages)
    }
  }
  const nodeId = (armId: string) => JSON.stringify([result.connection.id, result.connection.revision, armId.toLowerCase()])
  function resourceNode({ resource, children }: AzureResourceNode, tenantId: string, nested = false): AzureTreeNode {
    return {
      id: nodeId(resource.id),
      name: nested ? resource.name.split('/').at(-1) || resource.name : resource.name,
      url: azurePortalUrl(tenantId, resource.id),
      detail: [resource.type.split('/').at(-1), resource.location].filter(Boolean).join(' · '),
      children: children.map(child => resourceNode(child, tenantId, true)),
    }
  }
  const nodes = buildAzureHierarchy(catalog).map(({ subscription, groups, resources }): AzureTreeNode => {
    const armId = `/subscriptions/${subscription.id}`
    const messages = [...(noticesBySubscription.get(subscription.id.toLowerCase()) ?? [])]
    const children = [
      ...groups.map(group => ({
        id: nodeId(group.id),
        name: group.name,
        url: azurePortalUrl(subscription.tenantId, group.id),
        detail: !group.resources.length && !messages.length && !notices.size ? 'No visible resources' : 'Resource group',
        children: group.resources.map(resource => resourceNode(resource, subscription.tenantId)),
      })),
      ...resources.map(resource => resourceNode(resource, subscription.tenantId)),
    ]
    return {
      id: nodeId(armId),
      name: subscription.name,
      url: azurePortalUrl(subscription.tenantId, armId),
      detail: subscription.state && subscription.state.toLowerCase() !== 'enabled' ? subscription.state
        : !children.length && !messages.length && !notices.size ? 'No visible groups or resources' : undefined,
      notices: messages,
      children,
    }
  })
  return { ...result, nodes, notices: [...notices] }
}))

function toggle(id: string) {
  if (expanded.value.has(id)) expanded.value.delete(id)
  else expanded.value.add(id)
}

async function load(refresh = false) {
  if (props.view.signal.aborted) return
  controller?.abort()
  controller = new AbortController()
  const signal = AbortSignal.any([props.view.signal, controller.signal])
  loading.value = true
  readError.value = ''
  function receive(next: AzureInventorySnapshot) {
    if (!signal.aborted) snapshot.value = next
  }
  try {
    receive(await props.inventory.load({ signal, refresh, onUpdate: receive }))
  } catch {
    if (!signal.aborted) readError.value = 'Azure resources could not be loaded. Try refreshing.'
  } finally {
    if (!signal.aborted) loading.value = false
  }
}

watch([canRefresh, loading], () => {
  if (props.view.signal.aborted) return
  props.view.setPanelActions?.(canRefresh.value ? [{
    id: 'refresh-azure-resources',
    label: 'Refresh Azure resources',
    icon: 'refresh',
    disabled: loading.value,
    onClick: () => load(true),
  }] : [])
}, { immediate: true })

const unsubscribe = props.context.connections.subscribe(() => { void load() })
void load()
onBeforeUnmount(() => {
  controller?.abort()
  unsubscribe()
  props.view.setPanelActions?.([])
})
</script>

<template>
  <div class="az-browser fp-stack">
    <div v-if="!props.view.setPanelActions && canRefresh">
      <button class="fp-button" type="button" :disabled="loading" @click="load(true)">Refresh Azure resources</button>
    </div>
    <p v-if="loading" class="az-status fp-muted" role="status">{{ hasInventory ? 'Checking Azure resources…' : 'Loading Azure resources…' }}</p>
    <p v-if="readError" class="az-status fp-error" role="status">{{ readError }}</p>
    <p v-if="!loading && !sections.length && !readError" class="az-status fp-muted">Add an Azure Resource Manager connection in Customize to view your subscriptions.</p>
    <section v-for="section in sections" :key="section.connection.id" :aria-label="section.connection.name">
      <h3 v-if="sections.length > 1" class="az-connection">{{ section.connection.name }}</h3>
      <p v-if="section.connection.status === 'disconnected'" class="az-status fp-muted">Reconnect {{ section.connection.name }} in Customize.</p>
      <p v-else-if="section.connection.status === 'unavailable'" class="az-status fp-muted">{{ section.connection.name }} is unavailable. Check that the Azure Resource Manager add-on is installed.</p>
      <template v-else>
        <p v-if="section.error" class="az-status fp-error" role="status">{{ section.error }}</p>
        <p v-if="section.error && section.inventory" class="az-status fp-muted">Showing the last loaded Azure inventory.</p>
        <p v-for="notice in section.notices" :key="notice" class="az-status fp-error" role="status">{{ notice }}</p>
        <AzureTree v-if="section.nodes.length" :nodes="section.nodes" :expanded="expanded" :toggle="toggle" />
        <p v-else-if="section.inventory && !section.notices.length" class="az-status fp-muted">No Azure subscriptions are visible to this connection.</p>
      </template>
    </section>
  </div>
</template>

<style scoped>
[data-plugin="az"] .az-browser { min-width: 0; gap: 8px; }
[data-plugin="az"] .az-connection { margin: 0 4px 3px; color: var(--muted); font-size: 12px; font-weight: 500; }
[data-plugin="az"] .az-status { margin: 2px 4px; }
</style>
