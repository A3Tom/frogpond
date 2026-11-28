import { onBeforeUnmount, onMounted, onUpdated, type Ref } from 'vue'

type Box = { top: number; bottom: number; left: number; right: number }
type LayoutInput = { widget: Box; naturalHeight: number; columns: Box[]; footer?: Box }
const overlapsWidth = (a: Box, b: Box) => a.left < b.right && a.right > b.left
const shifted = (box: Box, offset: number): Box => ({ ...box, top: box.top + offset, bottom: box.bottom + offset })
function clearBelow(box: Box, blockers: Box[]): number {
  let next = box
  for (const blocker of [...blockers].sort((a, b) => a.top - b.top)) {
    if (overlapsWidth(next, blocker) && next.bottom > blocker.top - 16 && next.top < blocker.bottom + 16) {
      next = shifted(next, blocker.bottom + 16 - next.top)
    }
  }
  return next.top - box.top
}

/** Keep the clock anchored; only surfaces beneath its widgets make room. */
export function clockWidgetLayout({ widget, naturalHeight, columns, footer }: LayoutInput) {
  const others = [...columns, ...(footer ? [footer] : [])]
  const available = Math.min(224, ...others.filter(box => overlapsWidth(widget, box) && box.bottom > widget.top)
    .map(box => box.top - widget.top - 16))
  const height = Math.min(naturalHeight, Math.max(96, available), 224)
  const visibleWidget = { ...widget, bottom: widget.top + height }
  const columnsOffset = Math.max(0, ...columns.map(box => clearBelow(box, [visibleWidget])))
  const occupied = [visibleWidget, ...columns.map(box => shifted(box, columnsOffset))]
  const footerOffset = footer ? clearBelow(footer, occupied) : 0
  return { height, columnsOffset, footerOffset }
}

export function useClockWidgetLayout(surface: Ref<HTMLElement | undefined>) {
  let observer: ResizeObserver | undefined
  const observed = new Set<Element>()
  let frame: number | undefined
  const offsets = { columnsOffset: 0, footerOffset: 0 }
  function measure() {
    frame = undefined
    const root = surface.value
    if (!root) return
    const widget = root.querySelector<HTMLElement>('.clock-widgets')
    if (!widget) {
      root.style.removeProperty('--clock-widgets-height')
      for (const key of ['columnsOffset', 'footerOffset'] as const) {
        root.style.removeProperty(`--${key}`)
        offsets[key] = 0
      }
      return
    }
    const localBox = (element: Element, offset = 0): Box => {
      const box = element.getBoundingClientRect()
      const origin = root.getBoundingClientRect().top
      return { top: box.top - origin + root.scrollTop - offset, bottom: box.bottom - origin + root.scrollTop - offset, left: box.left, right: box.right }
    }
    const footer = root.querySelector('.page-footer')
    const band = root.querySelector('.plugin-widgets')
    const bandBox = band ? localBox(band, offsets.columnsOffset) : undefined
    const result = clockWidgetLayout({
      widget: localBox(widget), naturalHeight: widget.scrollHeight,
      columns: [...root.querySelectorAll('.widget-column')].filter(column => column.children.length).map(column => {
        const box = localBox(column, offsets.columnsOffset)
        return bandBox ? { ...box, top: Math.max(box.top, bandBox.top), bottom: Math.min(box.bottom, bandBox.bottom) } : box
      }),
      ...(footer ? { footer: localBox(footer, offsets.footerOffset) } : {}),
    })
    root.style.setProperty('--clock-widgets-height', `${result.height}px`)
    for (const key of ['columnsOffset', 'footerOffset'] as const) {
      offsets[key] = result[key]
      root.style.setProperty(`--${key}`, `${result[key]}px`)
    }
  }
  function schedule() {
    if (frame === undefined) frame = requestAnimationFrame(measure)
  }
  function finishClockMove(event: TransitionEvent) {
    if (event.propertyName === 'top' && event.target instanceof Element && event.target.classList.contains('clock-widget')) schedule()
  }
  function connect() {
    if (!observer || !surface.value) return
    const elements = new Set<Element>([surface.value, ...surface.value.querySelectorAll('.clock-widget, .clock-widgets, .clock-plugin-widget, .widget-column, .page-footer')])
    for (const element of observed) if (!elements.has(element)) { observer.unobserve(element); observed.delete(element) }
    for (const element of elements) if (!observed.has(element)) { observer.observe(element); observed.add(element) }
    schedule()
  }
  onMounted(() => {
    if (typeof ResizeObserver === 'undefined') return
    observer = new ResizeObserver(schedule)
    window.addEventListener('resize', schedule)
    surface.value?.addEventListener('transitionend', finishClockMove)
    connect()
  })
  onUpdated(connect)
  onBeforeUnmount(() => {
    observer?.disconnect()
    window.removeEventListener('resize', schedule)
    surface.value?.removeEventListener('transitionend', finishClockMove)
    if (frame !== undefined) cancelAnimationFrame(frame)
  })
}
