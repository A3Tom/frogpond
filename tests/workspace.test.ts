import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type StorageListener = (event: { key: string; newValue: string | null }) => void

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value) }),
    removeItem: vi.fn((key: string) => { values.delete(key) }),
    clear: vi.fn(() => values.clear()),
  }
}

let storage: ReturnType<typeof memoryStorage>
let listeners: StorageListener[]

beforeEach(() => {
  vi.resetModules()
  storage = memoryStorage()
  listeners = []
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('window', {
    addEventListener: (type: string, listener: StorageListener) => {
      if (type === 'storage') listeners.push(listener)
    },
  })
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 10, 26, 12))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('persistent workspace', () => {
  it('defaults to labelled buttons and saves each icon-only preference independently across reloads', async () => {
    const { useWorkspace, WORKSPACE_STORAGE_KEY } = await import('../src/composables/useWorkspace')
    const workspace = useWorkspace()
    expect(workspace.state.settings).toMatchObject({ customizeIconOnly: false, locationIconOnly: false, todoIconOnly: false, frogpondIconOnly: false })
    const taskId = workspace.addTask(workspace.state.activeListId, 'Keep this task')
    workspace.updateSettings({ customizeIconOnly: true, todoIconOnly: true, frogpondIconOnly: true })
    expect(JSON.parse(storage.getItem(WORKSPACE_STORAGE_KEY)!).settings).toMatchObject({ customizeIconOnly: true, locationIconOnly: false, todoIconOnly: true, frogpondIconOnly: true })
    vi.resetModules()
    const reloaded = (await import('../src/composables/useWorkspace')).useWorkspace()
    expect(reloaded.state.settings).toMatchObject({ customizeIconOnly: true, locationIconOnly: false, todoIconOnly: true, frogpondIconOnly: true })
    expect(reloaded.state.lists[0]!.tasks[0]!.id).toBe(taskId)
    reloaded.updateSettings({ locationIconOnly: true, customizeIconOnly: false })
    expect(reloaded.state.settings).toMatchObject({ customizeIconOnly: false, locationIconOnly: true, todoIconOnly: true, frogpondIconOnly: true })
  })

  it('fills legacy button preferences without rewriting storage and ignores invalid boolean values', async () => {
    const { useWorkspace, WORKSPACE_STORAGE_KEY, parseWorkspace } = await import('../src/composables/useWorkspace')
    const legacy = {
      version: 1, lists: [{ id: 'retained', name: 'Work', tasks: [] }], activeListId: 'retained',
      settings: { name: 'Alex', todoPosition: 'left' }, photoOffset: 0, photoDate: '2026-11-26',
    }
    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(legacy))
    storage.setItem.mockClear()
    const workspace = useWorkspace()
    expect(workspace.state.settings).toMatchObject({ name: 'Alex', todoPosition: 'left', customizeIconOnly: false, locationIconOnly: false, todoIconOnly: false, frogpondIconOnly: false })
    expect(workspace.state.activeListId).toBe('retained')
    expect(storage.setItem).not.toHaveBeenCalled()
    expect(parseWorkspace(JSON.stringify({ ...legacy, settings: { customizeIconOnly: true, locationIconOnly: true, todoIconOnly: true } }))!.settings)
      .toMatchObject({ customizeIconOnly: true, locationIconOnly: true, todoIconOnly: true, frogpondIconOnly: false })
    expect(parseWorkspace(JSON.stringify({ ...legacy, settings: { customizeIconOnly: 'true', locationIconOnly: 1, todoIconOnly: null, frogpondIconOnly: 'yes' } }))!.settings)
      .toMatchObject({ customizeIconOnly: false, locationIconOnly: false, todoIconOnly: false, frogpondIconOnly: false })
    workspace.updateSettings({ customizeIconOnly: true, frogpondIconOnly: true })
    workspace.updateSettings(JSON.parse('{"customizeIconOnly":"false","locationIconOnly":1,"todoIconOnly":null,"frogpondIconOnly":1}'))
    expect(workspace.state.settings).toMatchObject({ customizeIconOnly: true, locationIconOnly: false, todoIconOnly: false, frogpondIconOnly: true })
  })

  it('keeps lists and tasks independent and restores them after a reload', async () => {
    const { useWorkspace, WORKSPACE_STORAGE_KEY } = await import('../src/composables/useWorkspace')
    const workspace = useWorkspace()
    expect(useWorkspace()).toBe(workspace)
    const firstList = workspace.state.activeListId
    const workList = workspace.addList('  Work  ')!
    const task = workspace.addTask(workList, '  Ship the POC  ')!
    workspace.toggleTask(workList, task)
    workspace.updateTask(workList, task, 'Ship the first version')
    expect(workspace.state.lists.find(list => list.id === firstList)!.tasks).toEqual([])
    expect(workspace.state.lists.find(list => list.id === workList)!.tasks[0]).toMatchObject({
      title: 'Ship the first version', completed: true,
    })
    expect(storage.getItem(WORKSPACE_STORAGE_KEY)).toContain('Ship the first version')

    vi.resetModules()
    const reloaded = (await import('../src/composables/useWorkspace')).useWorkspace()
    expect(reloaded.state.activeListId).toBe(workList)
    expect(reloaded.state.lists.find(list => list.id === workList)!.tasks[0]!.completed).toBe(true)
  })

  it('rejects blank entries, keeps an active list after deletion, and preserves the final list', async () => {
    const workspace = (await import('../src/composables/useWorkspace')).useWorkspace()
    expect(workspace.addList('   ')).toBeNull()
    expect(workspace.addTask(workspace.state.activeListId, '   ')).toBeNull()
    const list = workspace.addList('Work')!
    workspace.addTask(list, 'Keep')
    const done = workspace.addTask(list, 'Done')!
    workspace.toggleTask(list, done)
    expect(workspace.clearCompleted(list)).toBe(1)
    expect(workspace.state.lists.find(value => value.id === list)!.tasks.map(task => task.title)).toEqual(['Keep'])
    expect(workspace.deleteList(list)).toBe(true)
    expect(workspace.state.lists.some(value => value.id === workspace.state.activeListId)).toBe(true)
    workspace.deleteList(workspace.state.lists[1]!.id)
    expect(workspace.deleteList(workspace.state.activeListId)).toBe(false)
    expect(workspace.state.lists).toHaveLength(1)
  })

  it('recovers from malformed saved data without crashing or writing over it immediately', async () => {
    const { useWorkspace, WORKSPACE_STORAGE_KEY } = await import('../src/composables/useWorkspace')
    storage.setItem(WORKSPACE_STORAGE_KEY, '{"version":1,"lists":[null]}')
    storage.setItem.mockClear()
    const workspace = useWorkspace()
    expect(workspace.state.lists.map(list => list.name)).toEqual(['Today', 'Personal'])
    expect(workspace.storageError.value).toBeTruthy()
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('continues working when storage is blocked or full', async () => {
    storage.getItem.mockImplementation(() => { throw new Error('Storage blocked') })
    storage.setItem.mockImplementation(() => { throw new Error('Storage full') })
    const workspace = (await import('../src/composables/useWorkspace')).useWorkspace()
    expect(workspace.storageError.value).toContain('unavailable')
    const taskId = workspace.addTask(workspace.state.activeListId, 'Still usable')
    expect(taskId).toBeTruthy()
    expect(workspace.state.lists[0]!.tasks[0]!.title).toBe('Still usable')
    expect(workspace.storageError.value).toContain('could not be saved')
  })

  it('accepts changes from another tab without writing them back', async () => {
    const { useWorkspace, WORKSPACE_STORAGE_KEY } = await import('../src/composables/useWorkspace')
    const workspace = useWorkspace()
    const incoming = JSON.parse(JSON.stringify(workspace.state))
    incoming.settings.name = 'Alex'
    incoming.settings.locationIconOnly = true
    incoming.settings.frogpondIconOnly = true
    incoming.lists[0].tasks.push({ id: 'remote-task', title: 'From another tab', completed: false, createdAt: new Date().toISOString() })
    storage.setItem.mockClear()
    for (const listener of listeners) listener({ key: WORKSPACE_STORAGE_KEY, newValue: JSON.stringify(incoming) })
    expect(workspace.state.settings.name).toBe('Alex')
    expect(workspace.state.settings.locationIconOnly).toBe(true)
    expect(workspace.state.settings.frogpondIconOnly).toBe(true)
    expect(workspace.state.lists[0]!.tasks[0]!.title).toBe('From another tab')
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('validates preference values and resets the manual photo choice at local midnight', async () => {
    const workspace = (await import('../src/composables/useWorkspace')).useWorkspace()
    workspace.updateSettings({ overlay: 5, name: '  Alex  ' })
    expect(workspace.state.settings.overlay).toBe(0.85)
    expect(workspace.state.settings.name).toBe('Alex')
    expect(workspace.state.settings.clockFormat).toBe('24')
    workspace.nextPhoto()
    workspace.nextPhoto()
    expect(workspace.state.photoOffset).toBe(2)
    vi.setSystemTime(new Date(2026, 10, 27, 0, 0, 1))
    workspace.resetPhotoOffset()
    expect(workspace.state.photoOffset).toBe(0)
    expect(workspace.state.photoDate).toBe('2026-11-27')
  })
})
