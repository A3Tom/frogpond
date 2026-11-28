import os from 'node:os'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { scanRepositories } from './scanner.mjs'

const littleEndian = os.endianness() === 'LE'
export function encodeMessage(value) {
  const payload = Buffer.from(JSON.stringify(value), 'utf8')
  if (payload.length > 1024 * 1024) throw new Error('Native response exceeded the message size limit.')
  const header = Buffer.alloc(4)
  if (littleEndian) header.writeUInt32LE(payload.length)
  else header.writeUInt32BE(payload.length)
  return Buffer.concat([header, payload])
}

export async function respond(request) {
  if (!request || request.version !== 1 || request.action !== 'scan' || typeof request.root !== 'string') return { version: 1, error: 'Unsupported repository helper request.' }
  try { return await scanRepositories(request.root) } catch (error) {
    // Never forward filesystem details, Git stderr, or unexpected raw exceptions.
    const allowed = new Set(['Choose an existing repositories directory.', 'The repositories directory could not be read.', 'Git is not installed or is unavailable.'])
    return { version: 1, error: error instanceof Error && allowed.has(error.message) ? error.message : 'The repository scan could not be completed.' }
  }
}

export async function runHost(input = process.stdin, output = process.stdout) {
  let buffer = Buffer.alloc(0)
  let length = null
  for await (const chunk of input) {
    buffer = Buffer.concat([buffer, chunk])
    if (length === null && buffer.length >= 4) {
      length = littleEndian ? buffer.readUInt32LE(0) : buffer.readUInt32BE(0)
      buffer = buffer.subarray(4)
      if (!length || length > 8192) { output.write(encodeMessage({ version: 1, error: 'Invalid repository helper message size.' })); return }
    }
    if (length !== null && buffer.length >= length) {
      let request
      try { request = JSON.parse(buffer.subarray(0, length).toString('utf8')) } catch {
        output.write(encodeMessage({ version: 1, error: 'Invalid repository helper JSON.' })); return
      }
      output.write(encodeMessage(await respond(request)))
      return
    }
  }
  // A truncated frame cannot produce a meaningful request.
  if (buffer.length || length !== null) output.write(encodeMessage({ version: 1, error: 'Incomplete repository helper message.' }))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runHost().catch(() => { process.stderr.write('Repository helper communication failed.\n'); process.exitCode = 1 })
}
