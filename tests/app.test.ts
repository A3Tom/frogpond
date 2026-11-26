import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let app: VueWrapper | undefined

async function openApp() {
  const { default: App } = await import('../src/App.vue')
  app = mount(App, { attachTo: document.body })
  return app
}

async function openTodos() {
  await app!.get('.todo-trigger').trigger('click')
}

async function addTask(title: string) {
  await app!.get('#new-task').setValue(title)
  await app!.get('.add-task-form').trigger('submit')
}

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 10, 26, 18, 33, 12))
})

afterEach(() => {
  app?.unmount()
  app = undefined
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('new-tab interactions', () => {
  it('creates independent lists and tasks, renames a list, and restores them after reopening', async () => {
    await openApp()
    await openTodos()
    await addTask('Read a chapter')
    const todayId = (app!.get('#active-list').element as HTMLSelectElement).value

    await app!.get('[aria-label="Create a list"]').trigger('click')
    await app!.get('#list-name').setValue('Work')
    await app!.get('.list-name-form').trigger('submit')
    expect(app!.get('#active-list').findAll('option').map(option => option.text())).toEqual(['Today', 'Personal', 'Work'])
    expect(app!.find('.task-row').exists()).toBe(false)
    await addTask('Build the prototype')
    const workId = (app!.get('#active-list').element as HTMLSelectElement).value

    await app!.get('[aria-label="Rename this list"]').trigger('click')
    await app!.get('#list-name').setValue('Projects')
    await app!.get('.list-name-form').trigger('submit')
    await app!.get('#active-list').setValue(todayId)
    expect(app!.get('.task-title').text()).toBe('Read a chapter')
    await app!.get('#active-list').setValue(workId)
    expect(app!.get('.task-title').text()).toBe('Build the prototype')

    app!.unmount()
    vi.resetModules()
    await openApp()
    await openTodos()
    expect((app!.get('#active-list').element as HTMLSelectElement).value).toBe(workId)
    expect(app!.get('#active-list').get('option:checked').text()).toBe('Projects')
    expect(app!.get('.task-title').text()).toBe('Build the prototype')
    expect(app!.get('.todo-count').text()).toBe('2')
  })

  it('edits, completes, clears, and deletes tasks and confirms list deletion', async () => {
    await openApp()
    await openTodos()
    await addTask('Draft')
    await addTask('Keep this task')
    await app!.get('[aria-label="Edit: Draft"]').trigger('click')
    await app!.get('[aria-label="Edit task"]').setValue('Finished draft')
    await app!.get('.task-edit-form').trigger('submit')
    expect(app!.find('[aria-label="Edit task"]').exists()).toBe(false)
    expect(app!.findAll('.task-title').map(task => task.text())).toEqual(['Finished draft', 'Keep this task'])
    await app!.get('[aria-label="Complete: Finished draft"]').setValue(true)
    expect(app!.get('.todo-footer').text()).toContain('1 task left')
    await app!.get('.todo-footer button').trigger('click')
    expect(app!.findAll('.task-title').map(task => task.text())).toEqual(['Keep this task'])
    await app!.get('[aria-label="Delete: Keep this task"]').trigger('click')
    expect(app!.find('.empty-tasks').exists()).toBe(true)

    await app!.get('[aria-label="Delete this list"]').trigger('click')
    expect(app!.get('[role="alert"]').text()).toContain('Delete “Today”')
    await app!.get('.delete-confirm .text-button').trigger('click')
    expect(app!.find('[role="alert"]').exists()).toBe(false)
    expect(app!.get('#active-list').findAll('option')).toHaveLength(2)
    await app!.get('[aria-label="Delete this list"]').trigger('click')
    await app!.get('.danger-button').trigger('click')
    expect(app!.get('#active-list').findAll('option').map(option => option.text())).toEqual(['Personal'])
    expect(app!.get('[aria-label="Delete this list"]').attributes('disabled')).toBeDefined()
    expect(app!.find('[role="alert"]').exists()).toBe(false)
  })

  it('applies clock, layout, and visibility preferences and saves them', async () => {
    await openApp()
    expect(app!.get('.clock-time').text()).toBe('18:33')
    await app!.get('.customize-button').trigger('click')
    await app!.get('#your-name').setValue('Alex')
    expect(app!.get('.clock-greeting').text()).toBe('Good evening, Alex.')

    const clickText = async (text: string) => {
      const button = app!.findAll('button').find(item => item.text() === text)
      expect(button).toBeDefined()
      await button!.trigger('click')
    }
    await clickText('12 hour')
    await app!.get('#showSeconds').trigger('click')
    expect(app!.get('.clock-time').text()).toBe('6:33:12')
    expect(app!.get('.clock-period').text()).toBe('PM')
    await clickText('Upper')
    await clickText('Left')
    expect(app!.get('.clock-widget').classes()).toContain('clock-widget--upper')
    expect(app!.get('.new-tab').classes()).toContain('todos-on-left')
    await app!.get('#photo-shade').setValue('0.4')
    expect(app!.get('.landscape-shade').attributes('style')).toContain('0.4')
    await app!.get('#showGreeting').trigger('click')
    await app!.get('#showQuote').trigger('click')
    await app!.get('#showTodos').trigger('click')
    expect(app!.find('.clock-greeting').exists()).toBe(false)
    expect(app!.find('.daily-thought').exists()).toBe(false)
    expect(app!.find('.todo-trigger').exists()).toBe(false)
    const saved = JSON.parse(localStorage.getItem('frogpond.workspace.v1')!)
    expect(saved.settings).toMatchObject({
      name: 'Alex', clockFormat: '12', showSeconds: true, clockPosition: 'upper',
      todoPosition: 'left', overlay: 0.4, showGreeting: false, showQuote: false, showTodos: false,
    })
  })

  it('keeps photo metadata paired with previews and starts a fresh daily choice at midnight', async () => {
    vi.setSystemTime(new Date(2026, 10, 26, 23, 59, 59))
    await openApp()
    expect(app!.get('.location-name').text()).toBe('Tuscany, Italy')
    await app!.get('.location-button').trigger('click')
    expect(app!.get('.photo-copy h3').text()).toBe('Tuscany')
    expect(app!.get('.photo-credit').text()).toContain('Grigory Mikhaylov')
    await app!.get('.photo-actions .soft-button').trigger('click')
    expect(app!.get('.photo-copy h3').text()).toBe('Lago di Braies')
    expect(app!.get('.landscape-image').attributes('src')).toBe('backgrounds/braies.jpg')
    await app!.get('.photo-actions .soft-button').trigger('click')
    expect(app!.get('.location-name').text()).toBe('Yosemite Valley, United States')
    await app!.get('.photo-actions .text-button').trigger('click')
    expect(app!.get('.location-name').text()).toBe('Tuscany, Italy')
    await app!.get('.photo-actions .soft-button').trigger('click')
    await app!.get('.photo-actions .soft-button').trigger('click')

    await vi.advanceTimersByTimeAsync(1_000)
    expect(app!.get('.clock-time').text()).toBe('00:00')
    expect(app!.get('.location-name').text()).toBe('Lago di Braies, Italy')
    const saved = JSON.parse(localStorage.getItem('frogpond.workspace.v1')!)
    expect(saved.photoDate).toBe('2026-11-27')
    expect(saved.photoOffset).toBe(0)

    await app!.get('.landscape-image').trigger('error')
    expect(app!.get('.landscape-image').attributes('src')).toBe('backgrounds/tuscany.jpg')
    expect(app!.get('.location-name').text()).toBe('Tuscany, Italy')
    expect(app!.get('.photo-credit').text()).toContain('Grigory Mikhaylov')
  })

  it('opens one panel at a time and restores focus when closed with Escape', async () => {
    await openApp()
    await openTodos()
    expect(app!.findAll('[role="dialog"]')).toHaveLength(1)
    await app!.get('.customize-button').trigger('click')
    expect(app!.find('.todo-panel').exists()).toBe(false)
    expect(app!.find('.settings-panel').exists()).toBe(true)
    expect(app!.findAll('[role="dialog"]')).toHaveLength(1)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await app!.vm.$nextTick()
    expect(app!.find('[role="dialog"]').exists()).toBe(false)
    expect(document.activeElement).toBe(app!.get('.customize-button').element)
  })
})
