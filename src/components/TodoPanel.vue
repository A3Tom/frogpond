<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useWorkspace } from '../composables/useWorkspace'
import PanelShell from './PanelShell.vue'
import AppIcon from './AppIcon.vue'
import type { Task } from '../types'
defineEmits<{ close: [] }>()
const workspace = useWorkspace()
const { state } = workspace
const activeList = computed(() => state.lists.find(list => list.id === state.activeListId) ?? state.lists[0]!)
const remaining = computed(() => activeList.value.tasks.filter(task => !task.completed).length)
const completed = computed(() => activeList.value.tasks.length - remaining.value)
const draft = ref('')
const listMode = ref<'new' | 'rename' | null>(null)
const listName = ref('')
const listInput = ref<HTMLInputElement>()
const editingTask = ref<string | null>(null)
const taskTitle = ref('')
const taskInput = ref<HTMLInputElement[]>()
const confirmingDelete = ref(false)

function addTask() {
  if (workspace.addTask(activeList.value.id, draft.value)) draft.value = ''
}
async function editList(mode: 'new' | 'rename') {
  listMode.value = mode
  confirmingDelete.value = false
  listName.value = mode === 'rename' ? activeList.value.name : ''
  await nextTick()
  listInput.value?.focus()
  listInput.value?.select()
}
function saveList() {
  const saved = listMode.value === 'new'
    ? workspace.addList(listName.value)
    : workspace.renameList(activeList.value.id, listName.value)
  if (saved) { listMode.value = null; listName.value = ''; draft.value = '' }
}
function changeList(event: Event) {
  workspace.selectList((event.target as HTMLSelectElement).value)
  editingTask.value = null
  listMode.value = null
  confirmingDelete.value = false
  draft.value = ''
}
async function editTask(task: Task) {
  editingTask.value = task.id
  taskTitle.value = task.title
  await nextTick()
  taskInput.value?.[0]?.focus()
  taskInput.value?.[0]?.select()
}
function saveTask() {
  if (editingTask.value && workspace.updateTask(activeList.value.id, editingTask.value, taskTitle.value)) editingTask.value = null
}
function deleteList() {
  workspace.deleteList(activeList.value.id)
  confirmingDelete.value = false
  editingTask.value = null
  draft.value = ''
}
</script>

<template>
  <PanelShell class="todo-panel" title="Your lists" eyebrow="A LITTLE SPACE FOR WHAT’S NEXT" @close="$emit('close')">
    <div class="list-toolbar">
      <div class="select-wrap">
        <label class="sr-only" for="active-list">Current to-do list</label>
        <select id="active-list" :value="state.activeListId" @change="changeList"><option v-for="list in state.lists" :key="list.id" :value="list.id">{{ list.name }}</option></select>
        <AppIcon name="chevron" :size="16" />
      </div>
      <button class="icon-button" type="button" aria-label="Create a list" title="Create a list" @click="editList('new')"><AppIcon name="plus" :size="19" /></button>
      <button class="icon-button" type="button" aria-label="Rename this list" title="Rename this list" @click="editList('rename')"><AppIcon name="edit" :size="16" /></button>
      <button class="icon-button" type="button" aria-label="Delete this list" title="Delete this list" :disabled="state.lists.length <= 1" @click="confirmingDelete = !confirmingDelete; listMode = null"><AppIcon name="trash" :size="16" /></button>
    </div>

    <form v-if="listMode" class="inline-form list-name-form" @submit.prevent="saveList" @keydown.esc.stop="listMode = null">
      <label class="sr-only" for="list-name">{{ listMode === 'new' ? 'New list name' : 'List name' }}</label>
      <input id="list-name" ref="listInput" v-model="listName" class="text-field" :placeholder="listMode === 'new' ? 'Name your new list' : 'List name'" maxlength="80" required />
      <button class="icon-button" type="submit" aria-label="Save list" :disabled="!listName.trim()"><AppIcon name="check" :size="18" /></button>
      <button class="icon-button" type="button" aria-label="Cancel list editing" @click="listMode = null"><AppIcon name="close" :size="16" /></button>
    </form>
    <div v-if="confirmingDelete" class="delete-confirm" role="alert">
      <p>Delete “{{ activeList.name }}” and its {{ activeList.tasks.length }} tasks?</p>
      <div><button class="text-button" type="button" @click="confirmingDelete = false">Keep list</button><button class="danger-button" type="button" @click="deleteList">Delete list</button></div>
    </div>

    <div class="task-scroll">
      <div v-if="activeList.tasks.length === 0" class="empty-tasks"><div class="empty-icon"><AppIcon name="sun" :size="29" /></div><p>A fresh little start.</p><span>Add something you’d like to do.</span></div>
      <ul v-else class="task-list">
        <li v-for="task in activeList.tasks" :key="task.id" class="task-row" :class="{ 'task-row--completed': task.completed }">
          <form v-if="editingTask === task.id" class="inline-form task-edit-form" @submit.prevent="saveTask" @keydown.esc.stop="editingTask = null">
            <input ref="taskInput" v-model="taskTitle" class="text-field" aria-label="Edit task" maxlength="500" required />
            <button class="icon-button" type="submit" aria-label="Save task" :disabled="!taskTitle.trim()"><AppIcon name="check" :size="17" /></button>
            <button class="icon-button" type="button" aria-label="Cancel task editing" @click="editingTask = null"><AppIcon name="close" :size="16" /></button>
          </form>
          <template v-else>
            <label class="task-check"><input type="checkbox" :checked="task.completed" :aria-label="`Complete: ${task.title}`" @change="workspace.toggleTask(activeList.id, task.id)" /><span class="custom-check"><AppIcon v-if="task.completed" name="check" :size="12" /></span></label>
            <span class="task-title" @dblclick="editTask(task)">{{ task.title }}</span>
            <div class="task-actions"><button class="icon-button" type="button" :aria-label="`Edit: ${task.title}`" @click="editTask(task)"><AppIcon name="edit" :size="14" /></button><button class="icon-button" type="button" :aria-label="`Delete: ${task.title}`" @click="workspace.deleteTask(activeList.id, task.id)"><AppIcon name="close" :size="15" /></button></div>
          </template>
        </li>
      </ul>
    </div>
    <form class="add-task-form" @submit.prevent="addTask">
      <label class="sr-only" for="new-task">New task</label>
      <input id="new-task" v-model="draft" placeholder="Add a task…" autocomplete="off" maxlength="500" />
      <button class="icon-button" type="submit" aria-label="Add task" :disabled="!draft.trim()"><AppIcon name="plus" :size="20" /></button>
    </form>
    <footer class="todo-footer"><span aria-live="polite">{{ remaining }} {{ remaining === 1 ? 'task' : 'tasks' }} left</span><button v-if="completed > 0" class="text-button" type="button" @click="workspace.clearCompleted(activeList.id)">Clear completed · {{ completed }}</button><span v-else class="saved-note">Saved in your browser</span></footer>
  </PanelShell>
</template>
