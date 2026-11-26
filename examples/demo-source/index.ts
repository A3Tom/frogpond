import type { SourceInstance, SourceRequest } from '../../src/plugins/sdk'

function wait(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, milliseconds)
    function abort() { clearTimeout(timer); reject(signal.reason) }
    signal.addEventListener('abort', abort, { once: true })
  })
}
function validate({ config }: SourceRequest) {
  if (!config.team?.trim()) throw new Error('Enter a team name.')
  if (!Number.isFinite(Number(config.delay || '150')) || Number(config.delay || '150') < 0) throw new Error('Delay must be a nonnegative number.')
  if (config.fail && !['true', 'false'].includes(config.fail)) throw new Error('Failure must be true or false.')
}
export function createSource(): SourceInstance {
  return {
    async connect(request) { validate(request); request.signal.throwIfAborted() },
    async query(request) {
      validate(request)
      if (request.capability !== 'items') throw new Error('Unsupported demo capability.')
      // A counter in shared extension storage makes actual source reads visible across tabs.
      const key = `frogpond.demo.requests.${request.connectionId}`
      const count = Number(localStorage.getItem(key) || '0') + 1
      localStorage.setItem(key, String(count))
      await wait(Math.min(Number(request.config.delay || '150'), 20_000), request.signal)
      if (request.config.fail === 'true') throw new Error(`Simulated failure for ${request.config.team}.`)
      return {
        team: request.config.team!, requestCount: count,
        items: [
          { id: '1', title: `${request.config.team}: review the next change` },
          { id: '2', title: `${request.config.team}: ship something small` },
          { id: '3', title: `${request.config.team}: leave room to explore` },
        ],
      }
    },
  }
}
