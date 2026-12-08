<script lang="ts">
export interface AzureTreeNode {
  id: string
  name: string
  url: string
  detail?: string
  notices?: string[]
  children: AzureTreeNode[]
}
</script>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  nodes: AzureTreeNode[]
  expanded: ReadonlySet<string>
  toggle: (id: string) => void
  depth?: number
}>(), { depth: 0 })
</script>

<template>
  <ul class="az-tree" :class="{ 'az-tree--nested': props.depth > 0 && props.depth <= 6 }">
    <li v-for="node in props.nodes" :key="node.id">
      <div v-if="node.children.length" class="az-tree-row">
        <button
          class="az-tree-toggle"
          type="button"
          :aria-expanded="props.expanded.has(node.id)"
          :title="node.name"
          @click="props.toggle(node.id)"
        >
          <span class="az-tree-chevron" aria-hidden="true"></span>
          <span class="az-tree-name">{{ node.name }}</span>
          <span v-if="node.detail" class="az-tree-detail">{{ node.detail }}</span>
        </button>
        <a
          class="az-tree-open fp-link"
          :href="node.url"
          :aria-label="`Open ${node.name} in Azure Portal`"
          title="Open in Azure Portal"
          target="_blank"
          rel="noopener noreferrer"
        ><span aria-hidden="true">↗</span></a>
      </div>
      <a
        v-else
        class="az-tree-row az-tree-leaf fp-link"
        :href="node.url"
        :title="node.name"
        target="_blank"
        rel="noopener noreferrer"
      >
        <span class="az-tree-name">{{ node.name }}</span>
        <span v-if="node.detail" class="az-tree-detail">{{ node.detail }}</span>
        <span class="az-tree-open" aria-hidden="true">↗</span>
      </a>
      <p v-for="notice in node.notices" :key="notice" class="az-tree-notice fp-error" role="status">{{ notice }}</p>
      <AzureTree
        v-if="node.children.length && props.expanded.has(node.id)"
        :nodes="node.children"
        :expanded="props.expanded"
        :toggle="props.toggle"
        :depth="props.depth + 1"
      />
    </li>
  </ul>
</template>

<style scoped>
[data-plugin="az"] .az-tree { list-style: none; margin: 0; padding: 0; min-width: 0; }
[data-plugin="az"] .az-tree--nested { margin-inline-start: 6px; padding-inline-start: clamp(6px, 2vw, 12px); border-inline-start: 1px solid var(--line); }
[data-plugin="az"] .az-tree-row { display: flex; align-items: center; min-width: 0; min-height: 30px; }
[data-plugin="az"] .az-tree-row:hover,
[data-plugin="az"] .az-tree-row:focus-within { background: #ffffff09; }
[data-plugin="az"] .az-tree-toggle { border: 0; background: transparent; color: inherit; font: inherit; text-align: start; padding: 4px; cursor: pointer; }
[data-plugin="az"] .az-tree-toggle,
[data-plugin="az"] .az-tree-leaf { display: flex; align-items: center; flex: 1; gap: 7px; min-width: 0; }
[data-plugin="az"] .az-tree-leaf { padding-inline-start: 4px; }
[data-plugin="az"] .az-tree-leaf:hover { text-decoration: none; }
[data-plugin="az"] .az-tree-name,
[data-plugin="az"] .az-tree-detail { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-plugin="az"] .az-tree-name { flex: 0 1 auto; }
[data-plugin="az"] .az-tree-detail { flex: 0 2 auto; color: var(--muted); font-size: 11px; }
[data-plugin="az"] .az-tree-chevron { width: 5px; height: 5px; flex: 0 0 5px; margin-inline: 1px 3px; border-inline-end: 1px solid currentColor; border-block-end: 1px solid currentColor; transform: rotate(-45deg); }
[data-plugin="az"] .az-tree-toggle[aria-expanded="true"] .az-tree-chevron { transform: rotate(45deg) translateY(-2px); }
[data-plugin="az"] .az-tree-open { display: grid; place-items: center; min-height: 28px; flex: 0 0 26px; margin-inline-start: auto; color: var(--muted); }
[data-plugin="az"] .az-tree-open:hover { color: inherit; text-decoration: none; }
[data-plugin="az"] .az-tree-notice { margin: 2px 4px 5px; }
</style>
