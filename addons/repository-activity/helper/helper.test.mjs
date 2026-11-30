import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, utimes, rm, readFile, symlink } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { PassThrough } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { remoteWebUrl } from './remotes.mjs'
import { scanRepositories } from './scanner.mjs'
import { encodeMessage, runHost, respond } from './host.mjs'
import { install, registrationDirectory } from './install.mjs'

const runGit = (directory, ...args) => execFileSync('git', ['-C', directory, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
async function repository(directory) {
  await mkdir(directory, { recursive: true })
  runGit(directory, 'init', '-b', 'main')
  runGit(directory, 'config', 'user.email', 'test@example.invalid')
  runGit(directory, 'config', 'user.name', 'Test')
}
async function temporary(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'frogpond-helper-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}

test('remote links remove credentials and transport details and reject local/code URLs', () => {
  assert.equal(remoteWebUrl('git@github.com:someone/project.git'), 'https://github.com/someone/project')
  assert.equal(remoteWebUrl('ssh://git@github.com:2222/someone/project.git'), 'https://github.com/someone/project')
  assert.equal(remoteWebUrl('https://secret:token@github.com/someone/project.git?token=secret#token'), 'https://github.com/someone/project')
  assert.equal(remoteWebUrl('http://git.example.test:3000/someone/project.git'), 'http://git.example.test:3000/someone/project')
  for (const value of ['/home/repos/project.git', 'file:///tmp/repo', 'javascript:alert(1)', 'https://github.com/', 'not-a-remote', 'ssh://git@github.com/a/ repo']) assert.equal(remoteWebUrl(value), null)
})

test('scans nested roots, tracks local changes and excludes ignored files and symlink targets', async t => {
  const root = await temporary(t)
  const project = path.join(root, 'group', 'project')
  await repository(project)
  await mkdir(path.join(project, 'src'))
  await writeFile(path.join(project, '.gitignore'), 'ignored/\n')
  await writeFile(path.join(project, 'src', 'tracked.txt'), 'first')
  runGit(project, 'add', '.')
  runGit(project, 'commit', '-m', 'Initial')
  runGit(project, 'remote', 'add', 'origin', 'https://token@github.com/example/project.git')
  const trackedDate = new Date('2024-01-01T00:00:00Z')
  await utimes(path.join(project, '.gitignore'), trackedDate, trackedDate)
  await utimes(path.join(project, 'src', 'tracked.txt'), trackedDate, trackedDate)
  await writeFile(path.join(project, 'new.txt'), 'new file')
  const newDate = new Date('2025-01-02T03:04:05Z')
  await utimes(path.join(project, 'new.txt'), newDate, newDate)
  await mkdir(path.join(project, 'ignored'))
  await writeFile(path.join(project, 'ignored', 'noise'), 'noise')
  try { await symlink(path.join(project, 'ignored', 'noise'), path.join(project, 'linked-file')) }
  catch (error) {
    // Windows file symlinks need Developer Mode or an elevated process. Keep
    // scanning coverage available without requiring either from contributors.
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error
    t.diagnostic('File symlink coverage needs Windows Developer Mode; directory junction coverage remains enabled.')
  }
  const result = await scanRepositories(root)
  assert.equal(result.repositories.length, 1)
  const row = result.repositories[0]
  assert.equal(row.lastActivityAt, newDate.toISOString())
  assert.equal(row.dirty, true)
  assert.equal(row.branch, 'main')
  assert.equal(row.fullName, path.join('group', 'project'))
  assert.equal(row.remoteUrl, 'https://github.com/example/project')
  assert.ok(row.lastCommitAt)
  assert.equal(result.notices.length, 0)
})

test('discovers .git pointer worktrees and embedded repositories', async t => {
  const root = await temporary(t)
  const project = path.join(root, 'project')
  await repository(project)
  await writeFile(path.join(project, 'hello.txt'), 'hello')
  runGit(project, 'add', '.')
  runGit(project, 'commit', '-m', 'Initial')
  const worktree = path.join(root, 'worktree')
  runGit(project, 'worktree', 'add', '-b', 'other', worktree)
  await repository(path.join(project, 'embedded'))
  const result = await scanRepositories(root)
  assert.equal(result.repositories.length, 3)
  assert.equal(result.repositories.find(row => row.name === 'worktree').branch, 'other')
})

test('does not inspect tracked files through a directory replaced by a symlink', async t => {
  const root = await temporary(t)
  const project = path.join(root, 'project')
  const outside = await temporary(t)
  await repository(project)
  await mkdir(path.join(project, 'src'))
  await writeFile(path.join(project, 'src', 'file.txt'), 'initial')
  await writeFile(path.join(project, 'keep.txt'), 'retained')
  runGit(project, 'add', '.')
  runGit(project, 'commit', '-m', 'Initial')
  const expected = new Date('2023-01-01T00:00:00Z')
  await utimes(path.join(project, 'keep.txt'), expected, expected)
  await rm(path.join(project, 'src'), { recursive: true })
  await writeFile(path.join(outside, 'file.txt'), 'outside')
  await symlink(outside, path.join(project, 'src'), process.platform === 'win32' ? 'junction' : 'dir')
  const result = await scanRepositories(root)
  assert.equal(result.repositories[0].lastActivityAt, expected.toISOString())
})

test('bounded scans explicitly retain partial results and reject invalid roots', async t => {
  const root = await temporary(t)
  await repository(path.join(root, 'a'))
  await repository(path.join(root, 'b'))
  const result = await scanRepositories(root, { maxRepositories: 1 })
  assert.equal(result.repositories.length, 1)
  assert.ok(result.notices.some(notice => notice.includes('repository scan limit')))
  await assert.rejects(scanRepositories('relative'), /existing repositories directory/)
  await assert.rejects(scanRepositories(path.join(root, 'missing')), /could not be read/)
  const invalid = await respond({ version: 1, action: 'scan', root: 'relative' })
  assert.equal(invalid.version, 1)
  assert.match(invalid.error, /existing repositories directory/)
})

test('native framing accepts fragmented input and exits after one response', async () => {
  const input = new PassThrough()
  const output = new PassThrough()
  const chunks = []
  output.on('data', chunk => chunks.push(chunk))
  const pending = runHost(input, output)
  const message = encodeMessage({ version: 99, action: 'scan', root: '/unused' })
  input.write(message.subarray(0, 2))
  input.write(message.subarray(2, 6))
  input.end(message.subarray(6))
  await pending
  const response = Buffer.concat(chunks)
  assert.deepEqual(response, encodeMessage({ version: 1, error: 'Unsupported repository helper request.' }))
})

test('native helper process writes only one framed response and exits', async t => {
  const root = await temporary(t)
  await repository(path.join(root, 'project'))
  let response
  try {
    response = execFileSync(process.execPath, [fileURLToPath(new URL('./host.mjs', import.meta.url))], {
      input: encodeMessage({ version: 1, action: 'scan', root }), timeout: 9000,
    })
  } catch (error) {
    if (error.code !== 'EPERM') throw error
    t.skip('The execution sandbox prevents spawning a child Node process; framing and scanner remain covered in-process.')
    return
  }
  const expectedLength = os.endianness() === 'LE' ? response.readUInt32LE(0) : response.readUInt32BE(0)
  assert.equal(expectedLength, response.length - 4)
  const payload = JSON.parse(response.subarray(4).toString('utf8'))
  assert.equal(payload.kind, 'local')
  assert.equal(payload.repositories.length, 1)
})

test('native framing rejects excessive input and invalid JSON', async () => {
  const invalidJson = Buffer.concat([encodeMessage({}).subarray(0, 4), Buffer.from('xx')])
  for (const message of [Buffer.from([255, 255, 255, 127]), encodeMessage('invalid').subarray(0, 4), invalidJson]) {
    const input = new PassThrough()
    const output = new PassThrough()
    let total = 0
    output.on('data', chunk => { total += chunk.length })
    const pending = runHost(input, output)
    input.end(message)
    await pending
    assert.ok(total > 4)
  }
})

test('registration artifacts use explicit browser ID and installed Node without touching profiles', async t => {
  const output = await temporary(t)
  const extensionId = 'a'.repeat(32)
  const result = await install({ browser: 'edge', extensionId, output })
  const manifest = JSON.parse(await readFile(result.manifest, 'utf8'))
  assert.deepEqual(manifest.allowed_origins, [`chrome-extension://${extensionId}/`])
  assert.equal(manifest.name, 'com.frogpond.repositories')
  assert.equal(manifest.path, result.launcher)
  assert.ok((await readFile(result.launcher, 'utf8')).includes(process.execPath))
  assert.equal(registrationDirectory('edge', 'linux', '/tmp/user'), path.join('/tmp/user', '.config/microsoft-edge', 'NativeMessagingHosts'))
  await assert.rejects(install({ browser: 'edge', extensionId: 'invalid', output }), /extension ID/)
})
