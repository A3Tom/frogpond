import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkAzure, GUID, InventoryError, loadInventory } from './inventory.mjs'

const littleEndian = os.endianness() === 'LE'
const MAX_REQUEST_BYTES = 1024
const MAX_MESSAGE_BYTES = 512 * 1024
const RECORDS_PER_MESSAGE = 50
const DEADLINE_MS = 7_800

function writeMessage(output, message) {
  const payload = Buffer.from(JSON.stringify({ version: 1, ...message }), 'utf8')
  if (payload.length > MAX_MESSAGE_BYTES) throw new Error('Native Azure message exceeded the size limit.')
  const header = Buffer.alloc(4)
  if (littleEndian) header.writeUInt32LE(payload.length)
  else header.writeUInt32BE(payload.length)
  return new Promise((resolve, reject) => output.write(Buffer.concat([header, payload]), error => error ? reject(error) : resolve()))
}

async function writeEntries(output, kind, entries, signal) {
  let batch = []
  let bytes = 0
  for (const entry of entries) {
    if (signal.aborted) return
    const size = Buffer.byteLength(JSON.stringify(entry), 'utf8') + 1
    if (batch.length === RECORDS_PER_MESSAGE || bytes + size > MAX_MESSAGE_BYTES - 1024) {
      await writeMessage(output, { kind, entries: batch })
      batch = []
      bytes = 0
    }
    batch.push(entry)
    bytes += size
  }
  if (batch.length && !signal.aborted) await writeMessage(output, { kind, entries: batch })
}

async function readRequest(input) {
  let buffer = Buffer.alloc(0)
  let length
  for await (const chunk of input.iterator({ destroyOnReturn: false })) {
    if (buffer.length + chunk.length > MAX_REQUEST_BYTES + 4) break
    buffer = Buffer.concat([buffer, chunk])
    if (length === undefined && buffer.length >= 4) {
      length = littleEndian ? buffer.readUInt32LE() : buffer.readUInt32BE()
      if (length < 1 || length > MAX_REQUEST_BYTES) break
    }
    if (length !== undefined && buffer.length >= length + 4) {
      try {
        if (buffer.length !== length + 4) break
        const request = JSON.parse(buffer.subarray(4).toString('utf8'))
        if (request?.version === 1 && (request.action === 'check' || request.action === 'inventory') && Object.keys(request).every(key => ['version', 'action', 'tenantId'].includes(key))) {
          if (request.tenantId === undefined) return { action: request.action }
          if (typeof request.tenantId === 'string' && GUID.test(request.tenantId)) return { action: request.action, tenantId: request.tenantId.toLowerCase() }
        }
      } catch { /* Use the same error for all malformed requests. */ }
      break
    }
  }
  throw new InventoryError('request')
}

export async function runHost(input = process.stdin, output = process.stdout, { check = checkAzure, inventory = loadInventory } = {}) {
  const disconnected = new AbortController()
  const stop = () => disconnected.abort()
  const deadline = AbortSignal.timeout(DEADLINE_MS)
  const signal = AbortSignal.any([deadline, disconnected.signal])
  try {
    const { action, tenantId } = await readRequest(input)
    input.once('end', stop)
    input.once('error', stop)
    input.resume()
    if (action === 'check') await check(signal, { tenantId })
    else {
      const catalog = await inventory(signal, { tenantId })
      for (const kind of ['subscriptions', 'resources', 'issues']) {
        await writeEntries(output, kind, catalog[kind], disconnected.signal)
      }
    }
    if (!disconnected.signal.aborted) await writeMessage(output, { kind: 'done' })
  } catch (error) {
    if (!disconnected.signal.aborted) await writeMessage(output, { kind: 'error', code: error instanceof InventoryError ? error.code : 'failed' })
  } finally {
    input.removeListener('end', stop)
    input.removeListener('error', stop)
    input.destroy()
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const reportFailure = () => { process.stderr.write('Azure resource helper communication failed.\n'); process.exitCode = 1 }
  process.stdout.on('error', reportFailure)
  runHost().catch(reportFailure)
}
