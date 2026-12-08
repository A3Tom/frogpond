import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { install, checkRegistration, flatpakRegistrationDirectory } from './install.mjs'

async function temporary(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'frogpond-flatpak-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}
const extensionId = 'a'.repeat(32)
const flatpakOptions = { browser: 'chrome', extensionId, flatpak: 'com.google.Chrome' }
const linuxOnly = { skip: process.platform !== 'linux' && 'Flatpak registration and D-Bus integration apply only to Linux.' }

test('Flatpak registration confines browser access to one read-only service and preserves explicit origins', linuxOnly, async t => {
  const output = await temporary(t)
  const result = await install({ ...flatpakOptions, output })
  const manifest = JSON.parse(await readFile(result.manifest, 'utf8'))
  const launcher = await readFile(result.launcher, 'utf8')
  const activation = await readFile(result.dbusService, 'utf8')
  assert.equal(flatpakRegistrationDirectory('com.google.Chrome', '/tmp/user'), '/tmp/user/.var/app/com.google.Chrome/config/google-chrome/NativeMessagingHosts')
  assert.deepEqual(manifest.allowed_origins, [`chrome-extension://${extensionId}/`])
  assert.equal(manifest.path, result.launcher)
  assert.match(launcher, /gdbus call --session --timeout 12/)
  assert.match(launcher, /3<&0 4>&1 1>\/dev\/null/)
  assert.ok(!launcher.includes('flatpak-spawn'))
  assert.match(activation, /Name=com\.frogpond\.Repositories/)
  assert.match(activation, /Exec=\/usr\/bin\/python3/)
  assert.equal(result.permissionCommand, 'flatpak override --user --talk-name=com.frogpond.Repositories com.google.Chrome')
  assert.equal((await checkRegistration({ ...flatpakOptions, output })).ok, true)
  await install({ ...flatpakOptions, extensionId: 'c'.repeat(32), output })
  const config = JSON.parse(await readFile(result.config, 'utf8'))
  assert.deepEqual(config.allowedOrigins, [`chrome-extension://${extensionId}/`, `chrome-extension://${'c'.repeat(32)}/`])
  assert.equal(config.nodeExecutable, process.execPath)
})

test('Flatpak registration retains unknown configuration and rejects mismatched platforms/apps', linuxOnly, async t => {
  const output = await temporary(t)
  const config = path.join(output, 'flatpak-bridge.json')
  await writeFile(config, '{"version":99,"private":"retained"}\n')
  await assert.rejects(install({ ...flatpakOptions, output }), /incompatible; it has been retained/)
  assert.equal(await readFile(config, 'utf8'), '{"version":99,"private":"retained"}\n')
  for (const options of [{ platform: 'darwin' }, { browser: 'edge' }, { flatpak: 'unknown.App' }]) await assert.rejects(install({ ...flatpakOptions, ...options, output }), /matching Linux Flatpak ID/)
  const check = await checkRegistration({ ...flatpakOptions, output })
  assert.equal(check.ok, false)
  assert.ok(check.checks.some(message => message.includes('manifest')))
})

test('private D-Bus activation forwards concurrent native frames, rejects other origins and exits idle', { ...linuxOnly, timeout: 25_000 }, async t => {
  const output = await temporary(t)
  const root = path.join(output, 'repositories')
  await mkdir(path.join(root, 'project'), { recursive: true })
  execFileSync('git', ['-C', path.join(root, 'project'), 'init', '-b', 'main'], { stdio: 'ignore' })
  await install({ ...flatpakOptions, output })
  let result
  try {
    result = execFileSync('dbus-run-session', ['--', '/usr/bin/python3', fileURLToPath(new URL('./flatpak-bridge-smoke.py', import.meta.url)), output, root, extensionId], {
      // The private bus looks in XDG_DATA_HOME before XDG_DATA_DIRS for services.
      env: { ...process.env, XDG_DATA_HOME: output, XDG_DATA_DIRS: '/usr/local/share:/usr/share' },
      timeout: 20_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (error) {
    const details = String(error.stderr ?? '')
    if (error.code === 'EPERM' || /Failed to bind socket.*Operation not permitted/.test(details)) {
      t.skip('The execution sandbox prevents private D-Bus socket creation; run this focused check outside the sandbox.')
      return
    }
    throw error
  }
  assert.match(result, /two native scans, origin rejection and idle exit passed/)
})
