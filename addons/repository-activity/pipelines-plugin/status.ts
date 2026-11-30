import type { PipelineStatus } from '../shared/pipelines'

export const statusLabel: Record<PipelineStatus, string> = {
  queued: 'Queued', running: 'Running', waiting: 'Waiting', succeeded: 'Succeeded',
  failed: 'Failed', partial: 'Partially succeeded', cancelled: 'Cancelled', skipped: 'Skipped', unknown: 'Unknown',
}
export function formatTime(value: string | null): string { return value ? new Date(value).toLocaleString() : 'Time unavailable' }

/** Match the repository cards; use the view's observation time rather than a timer. */
export function formatRelativeTime(value: string | null, observedAt: number): string {
  if (!value) return '—'
  const elapsed = Math.max(0, observedAt - Date.parse(value))
  if (elapsed < 60_000) return 'Just now'
  if (elapsed < 3_600_000) {
    const minutes = Math.floor(elapsed / 60_000)
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
  }
  if (elapsed < 86_400_000) {
    const hours = Math.floor(elapsed / 3_600_000)
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`
  }
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
