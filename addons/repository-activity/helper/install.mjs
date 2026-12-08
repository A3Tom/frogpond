import { mkdir, chmod, writeFile, readFile, access } from 'node:fs/promises'
import { constants } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const execute = promisify(execFile)
const here = path.dirname(fileURLToPath(import.meta.url))
export const hostName = 'com.frogpond.repositories'
export const bridgeName = 'com.frogpond.Repositories'
const repositoryHelper = {
  directory: here,
  slug: 'repositories',
  hostName,
  bridgeName,
  bridgeMethod: 'Scan',
  label: 'repository',
  description: 'Read-only local repository snapshots for Frogpond',
  connectionName: 'Local repositories',
}
const reloadArguments = ['call', '--session', '--timeout', '3', '--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.ReloadConfig']
const activationReloadCommand = '/usr/bin/gdbus ' + reloadArguments.join(' ')
const flatpakBrowsers = { 'com.google.Chrome': ['chrome', 'google-chrome'], 'org.chromium.Chromium': ['chromium', 'chromium'], 'com.microsoft.Edge': ['edge', 'microsoft-edge'] }

export function registrationDirectory(browser, platform = process.platform, userDirectory = os.homedir(), helper = repositoryHelper) {
  const linux = { chrome: '.config/google-chrome', chromium: '.config/chromium', edge: '.config/microsoft-edge' }
  const mac = { chrome: 'Library/Application Support/Google/Chrome', chromium: 'Library/Application Support/Chromium', edge: 'Library/Application Support/Microsoft Edge' }
  if (!Object.hasOwn(linux, browser)) throw new Error('Choose --browser chrome, chromium, or edge.')
  // Windows discovers the manifest through the registry, so keep a separate
  // manifest for each browser alongside the checkout's generated launchers.
  if (platform === 'win32') return path.join(helper.directory, 'dist', browser)
  const browsers = platform === 'linux' ? linux : platform === 'darwin' ? mac : null
  if (!browsers) throw new Error('Automatic native helper registration supports Linux, macOS, and Windows.')
  return path.join(userDirectory, browsers[browser], 'NativeMessagingHosts')
}

function quoteShell(value) { return `'${value.replaceAll("'", "'\\''")}'` }
export function windowsLauncher(nodeExecutable, hostScript) {
  function quoteBatch(value) {
    if (/["\r\n\0]/.test(value)) throw new Error('Helper installation paths cannot contain quotes or line breaks.')
    return `"${value.replaceAll('%', '%%')}"`
  }
  // Keep stdout exclusively for the binary native-messaging protocol. Explicit
  // UTF-8 handles non-ASCII checkout paths; delayed expansion would corrupt !.
  return `@echo off\r\nsetlocal DisableDelayedExpansion\r\nchcp 65001 >nul\r\n${quoteBatch(nodeExecutable)} ${quoteBatch(hostScript)}\r\n`
}
export function windowsRegistryKey(browser, nativeHost = hostName) {
  const browsers = { chrome: 'Google\\Chrome', chromium: 'Chromium', edge: 'Microsoft\\Edge' }
  if (!Object.hasOwn(browsers, browser)) throw new Error('Choose --browser chrome, chromium, or edge.')
  return `HKCU\\Software\\${browsers[browser]}\\NativeMessagingHosts\\${nativeHost}`
}
const registryOptions = { timeout: 4000, maxBuffer: 16_384, windowsHide: true }
export async function registerWindowsHost(browser, manifest, run = execute, nativeHost = hostName) {
  try {
    await run('reg.exe', ['ADD', windowsRegistryKey(browser, nativeHost), '/ve', '/t', 'REG_SZ', '/d', manifest, '/f'], registryOptions)
  } catch { throw new Error('The Windows helper registry entry could not be written. Run registration as your normal browser user and check access to HKEY_CURRENT_USER.') }
}
export async function checkWindowsRegistration(browser, manifest, run = execute, nativeHost = hostName) {
  try {
    // reg.exe QUERY uses the local console codepage. Read the value with explicit
    // UTF-8 instead so non-ASCII checkout paths also pass the registration check.
    const key = windowsRegistryKey(browser, nativeHost).replace(/^HKCU\\/, 'HKEY_CURRENT_USER\\')
    const script = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); [Console]::Write([Microsoft.Win32.Registry]::GetValue('${key}', '', ''))`
    const { stdout } = await run('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], registryOptions)
    const registered = String(stdout)
    if (registered && path.win32.normalize(registered).toLowerCase() === path.win32.normalize(manifest).toLowerCase()) return null
  } catch { /* Missing keys and inaccessible registry entries share recovery. */ }
  return 'The Windows registry entry is missing or points to another helper manifest. Register again for this browser and extension ID.'
}
function windowsRegistryFile(browser, manifest, nativeHost) {
  const value = manifest.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
  const key = windowsRegistryKey(browser, nativeHost).replace(/^HKCU\\/, 'HKEY_CURRENT_USER\\')
  return Buffer.from(`\uFEFFWindows Registry Editor Version 5.00\r\n\r\n[${key}]\r\n@="${value}"\r\n`, 'utf16le')
}
function quoteService(value) {
  if (/[\r\n\0]/.test(value)) throw new Error('Helper installation paths cannot contain line breaks.')
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}
function validate({ browser, extensionId, output, flatpak, platform = process.platform }) {
  if (typeof extensionId !== 'string' || !/^[a-p]{32}$/.test(extensionId)) throw new Error('Use the 32-character extension ID from its browser extensions page.')
  if (!['chrome', 'chromium', 'edge'].includes(browser)) throw new Error('Choose --browser chrome, chromium, or edge.')
  if (output && !path.isAbsolute(output)) throw new Error('--output must be an absolute directory.')
  if (flatpak && (platform !== 'linux' || !Object.hasOwn(flatpakBrowsers, flatpak) || flatpakBrowsers[flatpak][0] !== browser)) throw new Error('Use the matching Linux Flatpak ID: com.google.Chrome, org.chromium.Chromium, or com.microsoft.Edge.')
}
export function flatpakRegistrationDirectory(flatpak, userDirectory = os.homedir()) {
  if (!Object.hasOwn(flatpakBrowsers, flatpak)) throw new Error('Unsupported Flatpak browser ID.')
  return path.join(userDirectory, '.var/app', flatpak, 'config', flatpakBrowsers[flatpak][1], 'NativeMessagingHosts')
}
async function pythonDependency() {
  try {
    await execute('/usr/bin/python3', ['-c', 'from gi.repository import Gio, GLib'], { timeout: 3000, maxBuffer: 4096 })
  } catch { throw new Error('The Flatpak bridge needs /usr/bin/python3 and its PyGObject Gio bindings. Install the Python GObject/Gio package for your distribution, then register again.') }
}
function destinations({ browser, extensionId, output, flatpak, platform }, helper) {
  const windows = (platform ?? process.platform) === 'win32'
  const launcherDirectory = output ?? (flatpak ? path.join(os.homedir(), '.var/app', flatpak) : path.join(helper.directory, 'dist'))
  const destination = output ?? (flatpak ? flatpakRegistrationDirectory(flatpak) : registrationDirectory(browser, platform, os.homedir(), helper))
  if (windows && launcherDirectory.includes('%')) throw new Error('On Windows, use a helper checkout and output path without percent signs (%). The browser expands them before opening the batch launcher.')
  return {
    launcher: path.join(launcherDirectory, `frogpond-${helper.slug}-${browser}-${extensionId}${windows ? '.cmd' : ''}`),
    manifest: path.join(destination, `${helper.hostName}.json`),
    ...(windows ? { registryFile: path.join(destination, `${helper.hostName}.reg`), registryKey: windowsRegistryKey(browser, helper.hostName) } : {}),
    ...(flatpak ? {
      config: path.join(output ?? path.join(helper.directory, 'dist'), helper.bridgeConfig ?? 'flatpak-bridge.json'),
      dbusService: path.join(output ?? process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local/share'), 'dbus-1/services', `${helper.bridgeName}.service`),
      permissionCommand: `flatpak override --user --talk-name=${helper.bridgeName} ${flatpak}`,
    } : {}),
  }
}

export async function install(options, helper = repositoryHelper) {
  validate(options)
  const { browser, extensionId, output, flatpak } = options
  const windows = (options.platform ?? process.platform) === 'win32'
  const result = destinations(options, helper)
  const origin = `chrome-extension://${extensionId}/`
  const hostScript = path.join(helper.directory, 'host.mjs')
  let launcherText = windows ? windowsLauncher(process.execPath, hostScript) : `#!/bin/sh\nexec ${quoteShell(process.execPath)} ${quoteShell(hostScript)}\n`
  if (flatpak) {
    await pythonDependency()
    let previous = null
    try { previous = JSON.parse(await readFile(result.config, 'utf8')) }
    catch (error) { if (error.code !== 'ENOENT') throw new Error('Saved Flatpak bridge configuration is incompatible; it has been retained.') }
    if (previous !== null && (previous.version !== 1 || !Array.isArray(previous.allowedOrigins) || previous.allowedOrigins.length > 32 || previous.allowedOrigins.some(value => typeof value !== 'string' || !/^chrome-extension:\/\/[a-p]{32}\/$/.test(value)))) throw new Error('Saved Flatpak bridge configuration is incompatible; it has been retained.')
    const origins = [...new Set([...(previous?.allowedOrigins ?? []), origin])]
    if (origins.length > 32) throw new Error('The Flatpak bridge registration limit was reached; existing registrations were retained.')
    const config = { version: 1, nodeExecutable: process.execPath, allowedOrigins: origins }
    const profile = helper.bridgeProfile ? ` ${quoteService(helper.bridgeProfile)}` : ''
    const service = `[D-BUS Service]\nName=${helper.bridgeName}\nExec=/usr/bin/python3 ${quoteService(path.join(here, 'flatpak-bridge.py'))} ${quoteService(result.config)}${profile}\n`
    await mkdir(path.dirname(result.config), { recursive: true })
    await mkdir(path.dirname(result.dbusService), { recursive: true })
    await writeFile(result.config, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 })
    await chmod(result.config, 0o600)
    await writeFile(result.dbusService, service, { mode: 0o600 })
    // Chrome passes its extension origin as the first argument. Keep gdbus alive
    // until the service completes the fixed host subprocess, and isolate its
    // own stdout from the native protocol's stdout descriptor.
    const objectPath = '/' + helper.bridgeName.replaceAll('.', '/')
    launcherText = `#!/bin/sh\nset -eu\nif [ "$#" -ne 1 ] || [ "$1" != ${quoteShell(origin)} ]; then\n  echo 'Invalid Frogpond extension origin.' >&2\n  exit 1\nfi\nexec /usr/bin/gdbus call --session --timeout 12 --dest ${helper.bridgeName} --object-path ${objectPath} --method ${helper.bridgeName}.${helper.bridgeMethod} "$1" 3 4 3<&0 4>&1 1>/dev/null\n`
  }
  await mkdir(path.dirname(result.manifest), { recursive: true })
  await mkdir(path.dirname(result.launcher), { recursive: true })
  await writeFile(result.launcher, launcherText, { mode: 0o700 })
  if (!windows) await chmod(result.launcher, 0o700)
  await writeFile(result.manifest, JSON.stringify({
    name: helper.hostName,
    description: helper.description,
    path: result.launcher,
    type: 'stdio',
    allowed_origins: [origin],
  }, null, 2) + '\n', { mode: 0o600 })
  if (windows) {
    await writeFile(result.registryFile, windowsRegistryFile(browser, result.manifest, helper.hostName), { mode: 0o600 })
    if (!output) await registerWindowsHost(browser, result.manifest, execute, helper.hostName)
  }
  if (flatpak && !output) {
    // A session bus may not watch a newly created user services directory yet.
    // Refresh only after all registration files are ready; SSH/offline installs
    // still succeed and receive an explicit desktop-session recovery command.
    try {
      await execute('/usr/bin/gdbus', reloadArguments, { timeout: 4000, maxBuffer: 4096 })
      result.activationReloaded = true
    } catch {
      result.activationReloaded = false
      result.activationReloadCommand = activationReloadCommand
    }
  }
  return { ...result, generatedOnly: Boolean(output) }
}

export async function checkRegistration(options, helper = repositoryHelper) {
  validate(options)
  const result = destinations(options, helper)
  const checks = []
  if ((options.platform ?? process.platform) === 'win32' && !options.output) {
    const issue = await checkWindowsRegistration(options.browser, result.manifest, execute, helper.hostName)
    if (issue) checks.push(issue)
  }
  let manifest
  try { manifest = JSON.parse(await readFile(result.manifest, 'utf8')) }
  catch { checks.push('The native-host manifest is missing or unreadable. Register for this browser and extension ID.') }
  if (manifest) {
    if (manifest.name !== helper.hostName || manifest.type !== 'stdio' || !Array.isArray(manifest.allowed_origins) || !manifest.allowed_origins.includes(`chrome-extension://${options.extensionId}/`)) checks.push('The native-host manifest does not allow this Frogpond extension ID.')
    try { if (!path.isAbsolute(manifest.path)) throw new Error(); await access(manifest.path, constants.X_OK) }
    catch { checks.push('The registered helper launcher is missing or is not executable. Register again from this checkout.') }
  }
  if (options.flatpak) {
    try { await pythonDependency() } catch (error) { checks.push(error.message) }
    for (const filename of [result.config, result.dbusService]) {
      try { await access(filename, constants.R_OK) }
      catch { checks.push('The Flatpak bridge configuration or D-Bus activation service is missing. Register again with --flatpak.') }
    }
    if (!options.output) {
      try {
        const { stdout } = await execute('flatpak', ['info', '--show-permissions', options.flatpak], { timeout: 3000, maxBuffer: 16_384 })
        if (!new RegExp(`^${helper.bridgeName.replaceAll('.', '\\.')}=talk$`, 'm').test(stdout)) checks.push(`The browser cannot contact the ${helper.label} bridge yet. Run: ${result.permissionCommand}`)
      } catch { checks.push('The selected Flatpak browser could not be inspected. Confirm its app ID with flatpak list.') }
    }
  }
  return { ...result, ok: checks.length === 0, checks }
}

export async function runRegistration(args, helper = repositoryHelper) {
  if (args.includes('--help')) {
    process.stdout.write('Usage: node helper/install.mjs --browser chrome|chromium|edge --extension-id <id> [--flatpak <app-id>] [--check] [--output <absolute-directory>]\nRegisters one browser/extension ID on Linux, macOS, or Windows (current-user registry). --flatpak uses an on-demand, read-only D-Bus bridge on Linux and prints its one-service permission command. Keep this helper checkout and Node installation in place. --output only generates artifacts, including a .reg file on Windows; it does not change browser registration. --check inspects existing registration without changing it.\n')
    return
  }
  const options = {}
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--check') { options.check = true; continue }
    const key = { '--browser': 'browser', '--extension-id': 'extensionId', '--output': 'output', '--flatpak': 'flatpak' }[args[index]]
    if (!key || !args[index + 1] || args[index + 1].startsWith('--')) throw new Error('Use --help for the helper registration command.')
    options[key] = args[++index]
  }
  if (options.check) {
    const result = await checkRegistration(options, helper)
    process.stdout.write(`${result.ok ? 'Registration files are ready' : 'Registration needs attention'}: ${result.manifest}\n`)
    for (const item of result.checks) process.stdout.write(`${item}\n`)
    process.stdout.write('A registration check does not prove a browser connection.\n')
    if (options.flatpak) process.stdout.write('The browser must still be fully restarted after a Flatpak permission change.\n')
    if (!result.ok) process.exitCode = 1
    return
  }
  const result = await install(options, helper)
  process.stdout.write(`${result.generatedOnly ? 'Generated registration artifacts' : `Registered ${helper.label} helper`}: ${result.manifest}\n`)
  if (result.generatedOnly) process.stdout.write('Browser registration and Flatpak permissions were not changed.\n')
  else process.stdout.write(`Reload Frogpond, then create or reconnect a ${helper.connectionName} connection in Customize.\n`)
  if (result.activationReloaded === true) process.stdout.write('The session D-Bus activation list was refreshed.\n')
  else if (result.activationReloaded === false) process.stdout.write(`The session bus could not be refreshed from this terminal. Before reconnecting, run this command from your desktop session:\n${result.activationReloadCommand}\n`)
  if (result.permissionCommand) process.stdout.write(`Allow the ${helper.label} bridge, then fully quit and reopen the Flatpak browser:\n${result.permissionCommand}\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runRegistration(process.argv.slice(2)).catch(error => { process.stderr.write(`Repository helper: ${error.message}\n`); process.exitCode = 1 })
}
