import { reactive, ref, watch } from 'vue'
import type { Settings, Task, TodoList, Workspace } from '../types'
import { getLocalDateKey } from './useClock'

export const WORKSPACE_STORAGE_KEY = 'frogpond.workspace.v1'

const defaultSettings: Settings = {
  name: '',
  clockFormat: '24',
  showSeconds: false,
  showGreeting: true,
  showQuote: true,
  showTodos: true,
  customizeIconOnly: false,
  locationIconOnly: false,
  todoIconOnly: false,
  frogpondIconOnly: false,
  todoPosition: 'right',
  clockPosition: 'center',
  overlay: 0.24,
}

function makeId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function freshWorkspace(): Workspace {
  const today: TodoList = { id: makeId(), name: 'Today', tasks: [] }
  return {
    version: 1,
    lists: [today, { id: makeId(), name: 'Personal', tasks: [] }],
    activeListId: today.id,
    settings: { ...defaultSettings },
    photoOffset: 0,
    photoDate: getLocalDateKey(),
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max
}

function validTask(value: unknown): value is Task {
  return isRecord(value) && isText(value.id, 200) && isText(value.title, 500)
    && typeof value.completed === 'boolean' && typeof value.createdAt === 'string'
    && Number.isFinite(Date.parse(value.createdAt))
}

function validList(value: unknown): value is TodoList {
  if (!isRecord(value) || !isText(value.id, 200) || !isText(value.name, 80)
    || !Array.isArray(value.tasks) || !value.tasks.every(validTask)) return false
  return new Set(value.tasks.map(task => task.id)).size === value.tasks.length
}

/** Preserve recognized preferences and fill missing preferences with their defaults. */
function readSettings(value: unknown, base = defaultSettings): Settings {
  if (!isRecord(value)) return { ...base }
  const settings = { ...base }
  if (typeof value.name === 'string') settings.name = value.name.trim().slice(0, 80)
  if (value.clockFormat === '12' || value.clockFormat === '24') settings.clockFormat = value.clockFormat
  if (value.todoPosition === 'left' || value.todoPosition === 'right') settings.todoPosition = value.todoPosition
  if (value.clockPosition === 'center' || value.clockPosition === 'upper') settings.clockPosition = value.clockPosition
  for (const key of ['showSeconds', 'showGreeting', 'showQuote', 'showTodos', 'customizeIconOnly', 'locationIconOnly', 'todoIconOnly', 'frogpondIconOnly'] as const) {
    if (typeof value[key] === 'boolean') settings[key] = value[key]
  }
  if (typeof value.overlay === 'number' && Number.isFinite(value.overlay)) {
    settings.overlay = Math.min(0.85, Math.max(0, value.overlay))
  }
  return settings
}

export function parseWorkspace(raw: string): Workspace | null {
  try {
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.lists)
      || value.lists.length === 0 || !value.lists.every(validList)) return null
    const lists = value.lists
    if (new Set(lists.map(list => list.id)).size !== lists.length) return null
    const today = getLocalDateKey()
    return {
      version: 1,
      lists,
      activeListId: typeof value.activeListId === 'string' && lists.some(list => list.id === value.activeListId)
        ? value.activeListId : lists[0]!.id,
      settings: readSettings(value.settings),
      photoOffset: value.photoDate === today && Number.isSafeInteger(value.photoOffset)
        && (value.photoOffset as number) >= 0 ? value.photoOffset as number : 0,
      photoDate: today,
    }
  } catch {
    return null
  }
}

function createWorkspace() {
  const storageError = ref<string | null>(null)
  let initial = freshWorkspace()
  try {
    const stored = localStorage.getItem(WORKSPACE_STORAGE_KEY)
    if (stored !== null) {
      const restored = parseWorkspace(stored)
      if (restored) initial = restored
      else storageError.value = 'Saved data could not be read. A fresh workspace is ready to use.'
    }
  } catch {
    storageError.value = 'Browser storage is unavailable. Changes will last for this tab only.'
  }

  const state = reactive<Workspace>(initial)
  let acceptingStorageEvent = false

  watch(state, () => {
    if (acceptingStorageEvent) return
    try {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state))
      storageError.value = null
    } catch {
      storageError.value = 'Your changes could not be saved. They are still available in this tab.'
    }
  }, { deep: true, flush: 'sync' })

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event: StorageEvent) => {
      if (event.key !== WORKSPACE_STORAGE_KEY || event.newValue === null) return
      const incoming = parseWorkspace(event.newValue)
      if (!incoming) return
      acceptingStorageEvent = true
      try {
        Object.assign(state, incoming)
        storageError.value = null
      } finally {
        acceptingStorageEvent = false
      }
    })
  }

  const findList = (id: string) => state.lists.find(list => list.id === id)
  const findTask = (listId: string, taskId: string) => findList(listId)?.tasks.find(task => task.id === taskId)

  function addList(name: string): string | null {
    const title = name.trim()
    if (!title || title.length > 80) return null
    const id = makeId()
    state.lists.push({ id, name: title, tasks: [] })
    state.activeListId = id
    return id
  }

  function renameList(id: string, name: string): boolean {
    const list = findList(id)
    const title = name.trim()
    if (!list || !title || title.length > 80) return false
    list.name = title
    return true
  }

  function deleteList(id: string): boolean {
    const index = state.lists.findIndex(list => list.id === id)
    if (index < 0 || state.lists.length === 1) return false
    state.lists.splice(index, 1)
    if (state.activeListId === id) state.activeListId = state.lists[Math.min(index, state.lists.length - 1)]!.id
    return true
  }

  function selectList(id: string): boolean {
    if (!findList(id)) return false
    state.activeListId = id
    return true
  }

  function addTask(listId: string, title: string): string | null {
    const list = findList(listId)
    const text = title.trim()
    if (!list || !text || text.length > 500) return null
    const id = makeId()
    list.tasks.push({ id, title: text, completed: false, createdAt: new Date().toISOString() })
    return id
  }

  function updateTask(listId: string, taskId: string, title: string): boolean {
    const task = findTask(listId, taskId)
    const text = title.trim()
    if (!task || !text || text.length > 500) return false
    task.title = text
    return true
  }

  function toggleTask(listId: string, taskId: string): boolean {
    const task = findTask(listId, taskId)
    if (!task) return false
    task.completed = !task.completed
    return true
  }

  function deleteTask(listId: string, taskId: string): boolean {
    const list = findList(listId)
    const index = list?.tasks.findIndex(task => task.id === taskId) ?? -1
    if (!list || index < 0) return false
    list.tasks.splice(index, 1)
    return true
  }

  function clearCompleted(listId: string): number {
    const list = findList(listId)
    if (!list) return 0
    const count = list.tasks.filter(task => task.completed).length
    list.tasks = list.tasks.filter(task => !task.completed)
    return count
  }

  function updateSettings(settings: Partial<Settings>) {
    Object.assign(state.settings, readSettings(settings, state.settings))
  }

  function resetPhotoOffset() {
    if (state.photoDate !== getLocalDateKey()) {
      state.photoDate = getLocalDateKey()
      state.photoOffset = 0
    }
  }

  function nextPhoto() {
    resetPhotoOffset()
    state.photoOffset = Number.isSafeInteger(state.photoOffset + 1) ? state.photoOffset + 1 : 0
  }

  return {
    state, storageError, addList, renameList, deleteList, selectList,
    addTask, updateTask, toggleTask, deleteTask, clearCompleted,
    updateSettings, resetPhotoOffset, nextPhoto,
  }
}

let workspace: ReturnType<typeof createWorkspace> | undefined

/** All widgets share one workspace and one local-storage subscription. */
export function useWorkspace() {
  workspace ??= createWorkspace()
  return workspace
}
