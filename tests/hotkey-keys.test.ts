import { describe, expect, it, vi } from 'vitest'
import { hasHotkeyModifier, hotkeyFromEvent, hotkeysConflict, matchesHotkey, parseHotkey } from '../src/plugins/hotkeys'

function key(event: KeyboardEventInit) {
  return new KeyboardEvent('keydown', event)
}

describe('shortcut key capture', () => {
  it('captures Ctrl+Space in the same format used by typed shortcuts and matching', () => {
    const event = key({ key: ' ', code: 'Space', ctrlKey: true })
    expect(hotkeyFromEvent(event)).toBe('Ctrl+Space')
    expect(parseHotkey('Ctrl+Space')?.value).toBe('Ctrl+Space')
    expect(matchesHotkey(event, 'Ctrl+Space')).toBe(true)
    expect(matchesHotkey(key({ key: ' ', code: 'Space' }), 'Ctrl+Space')).toBe(false)
    expect(matchesHotkey(key({ key: ' ', code: 'Space', ctrlKey: true, shiftKey: true }), 'Ctrl+Space')).toBe(false)
  })

  it.each([
    [{ key: '1', code: 'Digit1' }, '1'],
    [{ key: '0', code: 'Digit0' }, '0'],
    [{ key: 'k', code: 'KeyK' }, 'K'],
    [{ key: 'K', code: 'KeyK', shiftKey: true }, 'Shift+K'],
    [{ key: '?', code: 'Slash', shiftKey: true }, 'Shift+/'],
    [{ key: ' ', code: 'Space' }, 'Space'],
    [{ key: 'Enter' }, 'Enter'],
    [{ key: 'ArrowDown' }, 'ArrowDown'],
    [{ key: 'F12' }, 'F12'],
    [{ key: 'k', code: 'KeyK', ctrlKey: true }, 'Ctrl+K'],
    [{ key: 'K', code: 'KeyK', metaKey: true, shiftKey: true }, 'Shift+Meta+K'],
    [{ key: 'ArrowDown', altKey: true }, 'Alt+ArrowDown'],
    [{ key: 'Enter', ctrlKey: true }, 'Ctrl+Enter'],
    [{ key: 'F12', ctrlKey: true, altKey: true }, 'Ctrl+Alt+F12'],
    [{ key: 'a', code: 'KeyQ', ctrlKey: true }, 'Ctrl+A'],
    [{ key: '!', code: 'Digit1', ctrlKey: true, shiftKey: true }, 'Ctrl+Shift+1'],
    [{ key: '?', code: 'Slash', ctrlKey: true, shiftKey: true }, 'Ctrl+Shift+/'],
    [{ key: '+', code: 'Equal', ctrlKey: true, shiftKey: true }, 'Ctrl+Shift+='],
  ] satisfies [KeyboardEventInit, string][])('normalizes supported keys and matches the captured combination (%j)', (init, expected) => {
    const event = key(init)
    expect(hotkeyFromEvent(event)).toBe(expected)
    expect(matchesHotkey(event, expected)).toBe(true)
  })

  it.each([
    { key: 'Control', ctrlKey: true },
    { key: 'Alt', altKey: true },
    { key: 'Shift', shiftKey: true },
    { key: 'Meta', metaKey: true },
    { key: 'Tab' },
    { key: 'Tab', ctrlKey: true },
    { key: 'Escape' },
    { key: 'Escape', ctrlKey: true },
    { key: 'Dead', ctrlKey: true },
    { key: 'Unidentified', ctrlKey: true },
    { key: 'k', ctrlKey: true, repeat: true },
    { key: 'k', ctrlKey: true, isComposing: true },
  ] satisfies KeyboardEventInit[])('ignores incomplete, unsupported or transient combinations (%j)', init => {
    expect(hotkeyFromEvent(key(init))).toBeNull()
  })

  it('does not turn AltGraph typing into a Ctrl+Alt binding', () => {
    const event = key({ key: 'q', ctrlKey: true, altKey: true })
    vi.spyOn(event, 'getModifierState').mockImplementation(modifier => modifier === 'AltGraph')
    expect(hotkeyFromEvent(event)).toBeNull()
    expect(matchesHotkey(event, 'Ctrl+Alt+Q')).toBe(false)
  })

  it('distinguishes typing shortcuts from modified shortcuts and keeps their conflicts separate', () => {
    expect(hasHotkeyModifier('1')).toBe(false)
    expect(hasHotkeyModifier('Shift+1')).toBe(false)
    expect(hasHotkeyModifier('Ctrl+1')).toBe(true)
    expect(hasHotkeyModifier('Mod+1')).toBe(true)
    expect(hotkeysConflict('1', '1')).toBe(true)
    expect(hotkeysConflict('k', 'K')).toBe(true)
    expect(hotkeysConflict('1', 'Ctrl+1')).toBe(false)
    expect(matchesHotkey(key({ key: '1', code: 'Digit1', ctrlKey: true }), '1')).toBe(false)
    expect(matchesHotkey(key({ key: '!', code: 'Digit1', shiftKey: true }), '1')).toBe(false)
  })

  it.each(['constructor', '__proto__', 'Ctrl+constructor', 'Mod+__proto__'])('rejects inherited object property names (%s)', shortcut => {
    expect(parseHotkey(shortcut)).toBeNull()
    expect(matchesHotkey(key({ key: 'x' }), shortcut)).toBe(false)
    expect(hotkeysConflict(shortcut, 'X')).toBe(false)
  })
})
