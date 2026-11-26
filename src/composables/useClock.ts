import { computed, onMounted, onUnmounted, ref, toValue, type MaybeRefOrGetter } from 'vue'
import type { Settings } from '../types'

/** Calendar days follow the user's local timezone, including at midnight. */
export function getLocalDateKey(date = new Date()): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

export function useClock(settings: MaybeRefOrGetter<Settings>) {
  const now = ref(new Date())
  let timer: ReturnType<typeof setInterval> | undefined

  const refresh = () => { now.value = new Date() }
  const refreshWhenVisible = () => {
    if (document.visibilityState === 'visible') refresh()
  }

  onMounted(() => {
    refresh()
    timer = setInterval(refresh, 1_000)
    document.addEventListener('visibilitychange', refreshWhenVisible)
  })

  onUnmounted(() => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', refreshWhenVisible)
  })

  const time = computed(() => {
    const { clockFormat, showSeconds } = toValue(settings)
    const hours = now.value.getHours()
    const hour = clockFormat === '12' ? String(hours % 12 || 12) : String(hours).padStart(2, '0')
    const minute = String(now.value.getMinutes()).padStart(2, '0')
    const second = showSeconds ? `:${String(now.value.getSeconds()).padStart(2, '0')}` : ''
    return `${hour}:${minute}${second}`
  })

  const period = computed(() => toValue(settings).clockFormat === '12'
    ? (now.value.getHours() < 12 ? 'AM' : 'PM')
    : '')

  const dateLabel = computed(() => new Intl.DateTimeFormat(undefined, {
    weekday: 'long', month: 'long', day: 'numeric',
  }).format(now.value))

  const greeting = computed(() => {
    const hour = now.value.getHours()
    if (hour < 12) return 'Good morning'
    if (hour < 18) return 'Good afternoon'
    return 'Good evening'
  })

  const dateKey = computed(() => getLocalDateKey(now.value))

  return { now, time, period, dateLabel, greeting, dateKey }
}
