import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { install, checkRegistration, registrationDirectory, windowsLauncher, windowsRegistryKey, registerWindowsHost, checkWindowsRegistration } from './install.mjs'
import { encodeMessage } from './host.mjs'

const execute = promisify(execFile)
const extensionId = 'a'.repeat(32)
async function temporary(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'frogpond-windows-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}

test('Windows artifacts use a quiet batch launcher and an explicit current-user registry manifest', async t => {
  const output = await temporary(t)
  const options = { browser: 'edge', extensionId, output, platform: 'win32' }
  const result = await install(options)
  assert.equal(result.generatedOnly, true)
  assert.equal(path.extname(result.launcher), '.cmd')
  const manifest = JSON.parse(await readFile(result.manifest, 'utf8'))
  assert.equal(manifest.path, result.launcher)
  assert.deepEqual(manifest.allowed_origins, [`chrome-extension://${extensionId}/`])
  const launcher = await readFile(result.launcher, 'utf8')
  assert.match(launcher, /^@echo off\r\nsetlocal DisableDelayedExpansion\r\n/)
  assert.ok(launcher.includes(`"${process.execPath.replaceAll('%', '%%')}"`))
  const registry = await readFile(result.registryFile)
  assert.equal(registry.readUInt16LE(0), 0xfeff)
  const text = registry.toString('utf16le')
  assert.ok(text.includes('[HKEY_CURRENT_USER\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.frogpond.repositories]'))
  assert.ok(text.includes(`@="${result.manifest.replaceAll('\\', '\\\\')}"`))
  assert.equal((await checkRegistration(options)).ok, true)
  assert.notEqual(registrationDirectory('chrome', 'win32'), registrationDirectory('edge', 'win32'))
  await rm(result.launcher)
  const missing = await checkRegistration(options)
  assert.equal(missing.ok, false)
  assert.ok(missing.checks.some(message => message.includes('launcher')))
  await assert.rejects(install({ ...options, output: path.join(output, '%PATH%') }), /without percent signs/)
})

test('Windows registry commands isolate browser keys and preserve paths with spaces and Unicode', async () => {
  const manifest = 'C:\\Users\\Zoë\\Frogpond & repos\\com.frogpond.repositories.json'
  const keys = {
    chrome: 'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.frogpond.repositories',
    chromium: 'HKCU\\Software\\Chromium\\NativeMessagingHosts\\com.frogpond.repositories',
    edge: 'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.frogpond.repositories',
  }
  for (const [browser, key] of Object.entries(keys)) {
    const calls = []
    const run = async (command, args, options) => {
      calls.push({ command, args, options })
      return { stdout: manifest.toUpperCase() }
    }
    assert.equal(windowsRegistryKey(browser), key)
    await registerWindowsHost(browser, manifest, run)
    assert.equal(await checkWindowsRegistration(browser, manifest, run), null)
    assert.equal(calls[0].command, 'reg.exe')
    assert.deepEqual(calls[0].args, ['ADD', key, '/ve', '/t', 'REG_SZ', '/d', manifest, '/f'])
    assert.equal(calls[1].command, 'powershell.exe')
    assert.deepEqual(calls[1].args.slice(0, -1), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command'])
    assert.ok(calls[1].args.at(-1).includes(key.replace(/^HKCU\\/, 'HKEY_CURRENT_USER\\')))
    assert.ok(calls[1].args.at(-1).includes('[System.Text.UTF8Encoding]::new($false)'))
    assert.ok(calls.every(call => call.options.windowsHide && !call.options.shell))
  }
})

test('Windows registry failures and stale registrations explain how to recover', async () => {
  const failure = async () => { throw new Error('private system details') }
  await assert.rejects(registerWindowsHost('chrome', 'C:\\helper.json', failure), /normal browser user/)
  for (const run of [failure, async () => ({ stdout: 'C:\\old-helper.json' })]) {
    assert.match(await checkWindowsRegistration('chrome', 'C:\\helper.json', run), /missing or points to another/)
  }
})

test('Windows batch paths retain percent signs and disable exclamation mark expansion', () => {
  const launcher = windowsLauncher('C:\\Program Files\\Node\\node.exe', 'C:\\Users\\Zoë\\repos %PATH% & wow!\\host.mjs')
  assert.match(launcher, /chcp 65001 >nul\r\n/)
  assert.ok(launcher.includes('"C:\\Users\\Zoë\\repos %%PATH%% & wow!\\host.mjs"'))
  for (const filename of ['bad\rpath', 'bad\npath', 'bad\0path', 'bad"path']) {
    assert.throws(() => windowsLauncher('C:\\node.exe', filename), /installation paths/)
  }
})

test('Windows generated launcher preserves native frames through cmd.exe', { skip: process.platform !== 'win32' && 'Requires Windows cmd.exe.' }, async t => {
  const output = await temporary(t)
  const root = path.join(output, 'repositories with spaces')
  await mkdir(path.join(root, 'project'), { recursive: true })
  await execute('git', ['-C', path.join(root, 'project'), 'init', '-b', 'main'])
  const { launcher } = await install({ browser: 'chrome', extensionId, output })
  // Exercise the batch decoder too, with characters that cmd can otherwise
  // expand or misread. This wrapper imports the actual native host unchanged.
  const unusual = path.join(output, 'Zoë %PATH% & wow!')
  await mkdir(unusual)
  const host = path.join(unusual, 'host.mjs')
  await writeFile(host, `import { runHost } from ${JSON.stringify(new URL('./host.mjs', import.meta.url).href)}; await runHost()\n`)
  await writeFile(launcher, windowsLauncher(process.execPath, host))
  const child = execFile('cmd.exe', ['/d', '/v:off', '/s', '/c', '"%FROGPOND_TEST_LAUNCHER%"'], {
    encoding: 'buffer', timeout: 10_000, windowsHide: true, windowsVerbatimArguments: true,
    env: { ...process.env, FROGPOND_TEST_LAUNCHER: launcher },
  })
  const response = new Promise((resolve, reject) => {
    const chunks = []
    child.stdout.on('data', chunk => chunks.push(chunk))
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`Launcher exited with ${code}`)))
  })
  child.stdin.end(encodeMessage({ version: 1, action: 'scan', root }))
  const frame = await response
  assert.equal(frame.readUInt32LE(0), frame.length - 4)
  const payload = JSON.parse(frame.subarray(4).toString('utf8'))
  assert.equal(payload.kind, 'local')
  assert.equal(payload.repositories[0].localPath, path.join(root, 'project'))
})
