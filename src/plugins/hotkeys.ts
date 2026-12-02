export interface ParsedHotkey {
  value: string
  key: string
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
  mod: boolean
}

const namedKeys: Record<string, string> = {
  space: 'Space', enter: 'Enter', arrowup: 'ArrowUp', arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft', arrowright: 'ArrowRight', home: 'Home', end: 'End',
  pageup: 'PageUp', pagedown: 'PageDown',
}
const punctuationKeys: Record<string, string> = {
  Slash: '/', Period: '.', Comma: ',', Semicolon: ';', Quote: "'", Backslash: '\\',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
}

/** Modified shortcuts only, so ordinary typing and Escape retain their meaning. */
export function parseHotkey(value: string): ParsedHotkey | null {
  if (typeof value !== 'string' || value.length > 80) return null
  const parts = value.trim().split('+').map(part => part.trim().toLowerCase())
  const rawKey = parts.pop()
  if (!rawKey || !parts.length || new Set(parts).size !== parts.length
    || parts.some(part => !['ctrl', 'alt', 'shift', 'meta', 'mod'].includes(part))) return null
  const mod = parts.includes('mod')
  if (mod && (parts.includes('ctrl') || parts.includes('meta'))) return null
  const key = namedKeys[rawKey] ?? (/^[a-z0-9]$/.test(rawKey) || /^f(?:[1-9]|1\d|2[0-4])$/.test(rawKey)
    ? rawKey.toUpperCase() : /^[\/.,;'\\\-=\[\]]$/.test(rawKey) ? rawKey : undefined)
  if (!key) return null
  const ctrl = parts.includes('ctrl'), alt = parts.includes('alt'), shift = parts.includes('shift'), meta = parts.includes('meta')
  if (!ctrl && !alt && !meta && !mod) return null
  return { value: [...(mod ? ['Mod'] : []), ...(ctrl ? ['Ctrl'] : []), ...(alt ? ['Alt'] : []), ...(shift ? ['Shift'] : []), ...(meta ? ['Meta'] : []), key].join('+'), key, ctrl, alt, shift, meta, mod }
}

export function matchesHotkey(event: KeyboardEvent, shortcut: string): boolean {
  const parsed = parseHotkey(shortcut)
  if (!parsed || event.isComposing || event.repeat || event.getModifierState?.('AltGraph')) return false
  const key = event.key === ' ' ? 'Space' : event.key
  // Shift changes printable event.key values; code retains the named key (e.g. Shift+1).
  const shiftedKey = event.shiftKey ? punctuationKeys[event.code] ?? (/^Digit[0-9]$/.test(event.code) ? event.code.slice(-1) : '') : ''
  return (key.toLowerCase() === parsed.key.toLowerCase() || shiftedKey === parsed.key)
    && event.altKey === parsed.alt && event.shiftKey === parsed.shift
    && (parsed.mod ? event.ctrlKey !== event.metaKey : event.ctrlKey === parsed.ctrl && event.metaKey === parsed.meta)
}

/** Mod accepts either Ctrl or Meta, so either explicit binding can overlap it. */
export function hotkeysConflict(left: string, right: string): boolean {
  const a = parseHotkey(left), b = parseHotkey(right)
  if (!a || !b || a.key !== b.key || a.alt !== b.alt || a.shift !== b.shift) return false
  if (a.mod && b.mod) return true
  if (a.mod) return b.ctrl !== b.meta
  if (b.mod) return a.ctrl !== a.meta
  return a.ctrl === b.ctrl && a.meta === b.meta
}
