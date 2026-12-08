import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { cp, mkdir, readFile, readdir, rename, rm, lstat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const store = path.join(root, '.frogpond-addons', 'packages')
const dist = path.join(root, 'dist')
const idPattern = /^[a-z0-9][a-z0-9._-]{0,79}$/
const nonempty = value => typeof value === 'string' && value.trim().length > 0
const uniqueStrings = value => Array.isArray(value) && value.length > 0 && value.every(nonempty) && new Set(value).size === value.length
const oneOf = (values, allowed) => uniqueStrings(values) && values.every(value => allowed.includes(value))

function localPath(value) {
  assert(nonempty(value) && !value.includes('\\') && !/[?#%\x00-\x1f]/.test(value), 'Use a plain relative package asset path')
  assert(!path.posix.isAbsolute(value) && !/^[a-z][a-z0-9+.-]*:/i.test(value), 'Package executable resources must be local')
  assert(!value.split('/').some(part => part === '..' || part === '.' || !part), 'Package asset path escapes its directory')
  assert(/^(?:[\w.-]+\/)*[\w.-]+$/.test(value), 'Use letters, numbers, dots, underscores and hyphens in package asset paths')
  return value
}

export function validateMetadata(metadata) {
  assert(metadata && typeof metadata === 'object' && !Array.isArray(metadata), 'Package metadata must be an object')
  assert(typeof metadata.id === 'string' && idPattern.test(metadata.id), 'Invalid package ID; use lowercase letters, digits, dots, underscores or hyphens')
  assert(metadata.id !== 'catalog.json', 'Package ID catalog.json is reserved for the local catalog')
  assert(nonempty(metadata.name) && nonempty(metadata.version), 'Package name and version are required')
  assert(metadata.apiVersion === 1, `Unsupported API version for ${metadata.id}`)
  assert(['plugin', 'data-source'].includes(metadata.kind), 'Package kind must be plugin or data-source')
  assert(/\.m?js$/.test(localPath(metadata.entry)), 'Package entry must be a compiled ES module (.js or .mjs)')
  if (metadata.styles !== undefined) {
    assert(Array.isArray(metadata.styles) && new Set(metadata.styles).size === metadata.styles.length, 'Invalid package styles')
    metadata.styles.forEach(style => assert(/\.css$/.test(localPath(style)), 'Package styles must be local CSS files'))
  }
  if (metadata.kind === 'plugin') {
    assert(metadata.views && (metadata.views.panel || metadata.views.widget), 'A plugin needs a panel or widget')
    if (metadata.icon !== undefined) assert(['repository', 'links', 'pipelines', 'search', 'azure'].includes(metadata.icon), 'Unsupported plugin launcher icon')
    if (metadata.views.panel?.presentation !== undefined) assert(['drawer', 'dialog'].includes(metadata.views.panel.presentation), 'Unsupported panel presentation')
    if (metadata.searchable !== undefined) assert(typeof metadata.searchable === 'boolean', 'Invalid search declaration')
    for (const [kind, sizes] of [['panel', ['regular', 'wide']], ['widget', ['compact', 'regular']]]) {
      const view = metadata.views[kind]
      if (view) assert(oneOf(view.sizes, sizes) && oneOf(view.positions, kind === 'panel' ? ['left', 'right'] : ['left', 'right', 'clock']), `Invalid ${kind} sizes or positions`)
    }
    if (metadata.views.settings !== undefined) assert(typeof metadata.views.settings === 'boolean', 'Invalid settings declaration')
    if (metadata.requires !== undefined) {
      assert(Array.isArray(metadata.requires), 'Invalid source requirements')
      metadata.requires.forEach(item => assert(item && typeof item.sourceId === 'string' && idPattern.test(item.sourceId) && nonempty(item.capability), 'Invalid source requirement'))
    }
    if (metadata.defaultConnections !== undefined) assert(metadata.defaultConnections === 'all', 'Unsupported default connection selection')
  } else {
    assert(uniqueStrings(metadata.capabilities), 'Source capabilities are required and must be unique')
    assert(Array.isArray(metadata.fields), 'Source fields must be an array')
    const keys = new Set()
    for (const field of metadata.fields) {
      assert(field && typeof field.key === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(field.key) && !['__proto__', 'constructor', 'prototype'].includes(field.key) && !keys.has(field.key), 'Invalid or duplicate source field')
      keys.add(field.key)
      assert(nonempty(field.label) && ['text', 'url', 'secret'].includes(field.type), 'Invalid source field label/type')
      if (field.required !== undefined) assert(typeof field.required === 'boolean', 'Invalid source field requirement')
      if (field.default !== undefined) assert(typeof field.default === 'string' && field.type !== 'secret', 'Secret fields must not have default credentials')
    }
  }
  // Catalog paths and revision always come from the installer, never the package author.
  const { path: ignoredPath, revision: ignoredRevision, ...clean } = metadata
  return clean
}

async function filesBelow(directory, relative = '') {
  const entries = await readdir(path.join(directory, relative), { withFileTypes: true })
  const files = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const name = relative ? `${relative}/${entry.name}` : entry.name
    assert(!entry.isSymbolicLink(), `Package symlinks are unsupported: ${name}`)
    if (entry.isDirectory()) files.push(...await filesBelow(directory, name))
    else { assert(entry.isFile(), `Unsupported package resource: ${name}`); files.push(name) }
  }
  return files
}

export async function inspectPackage(directory) {
  const details = await lstat(directory)
  assert(details.isDirectory() && !details.isSymbolicLink(), 'Package must be a real directory')
  const files = await filesBelow(directory)
  const metadata = validateMetadata(JSON.parse(await readFile(path.join(directory, 'frogpond.json'), 'utf8')))
  for (const resource of [metadata.entry, ...(metadata.styles ?? [])]) assert(files.includes(resource), `Missing package resource: ${resource}`)
  const hash = createHash('sha256')
  for (const file of files) {
    const data = await readFile(path.join(directory, file))
    hash.update(`${file.length}:${file}:${data.length}:`).update(data)
  }
  return { ...metadata, path: `addons/${metadata.id}/`, revision: hash.digest('hex') }
}

async function exists(target) { try { await lstat(target); return true } catch (error) { if (error.code === 'ENOENT') return false; throw error } }
async function replaceDirectory(staged, target) {
  const backup = `${target}.previous-${randomUUID()}`
  const hadTarget = await exists(target)
  if (hadTarget) await rename(target, backup)
  try { await rename(staged, target) } catch (error) { if (hadTarget) await rename(backup, target); throw error }
  if (hadTarget) await rm(backup, { recursive: true, force: true })
}

async function writePackages(targetDirectory, candidates) {
  assert(await exists(path.join(targetDirectory, 'index.html')), 'Build Frogpond before assembling additions')
  candidates.sort((a, b) => a.pkg.id.localeCompare(b.pkg.id))
  const packages = candidates.map(({ pkg }) => pkg)
  const staged = path.join(targetDirectory, `.addons-staging-${randomUUID()}`)
  await mkdir(staged)
  try {
    for (const { source, pkg } of candidates) {
      const destination = path.join(staged, pkg.id)
      await cp(source, destination, { recursive: true })
      const copy = await inspectPackage(destination)
      assert(copy.revision === pkg.revision, 'Package changed while copying; retry after its build finishes')
    }
    await writeFile(path.join(staged, 'catalog.json'), JSON.stringify({ version: 1, packages }, null, 2) + '\n')
    await replaceDirectory(staged, path.join(targetDirectory, 'addons'))
  } finally { await rm(staged, { recursive: true, force: true }) }
  return packages
}

// Release assembly uses only these explicit sources, never the private package store.
export async function assemblePackages(targetDirectory, sourceDirectories) {
  assert(Array.isArray(sourceDirectories), 'Package sources must be an array of directories')
  const candidates = []
  for (const directory of sourceDirectories) {
    const source = path.resolve(directory)
    const pkg = await inspectPackage(source)
    assert(!candidates.some(item => item.pkg.id === pkg.id), `Duplicate package ID in assembly: ${pkg.id}`)
    candidates.push({ source, pkg })
  }
  return writePackages(path.resolve(targetDirectory), candidates)
}

export async function restore() {
  assert(await exists(path.join(dist, 'index.html')), 'Build Frogpond before restoring additions')
  const directories = await exists(store) ? (await readdir(store, { withFileTypes: true })).filter(entry => !entry.name.startsWith('.')) : []
  const candidates = []
  for (const directory of directories) {
    assert(directory.isDirectory(), `Unexpected file in package store: ${directory.name}`)
    const source = path.join(store, directory.name)
    const pkg = await inspectPackage(source)
    assert(pkg.id === directory.name && !candidates.some(item => item.pkg.id === pkg.id), 'Package directory or duplicate ID is invalid')
    candidates.push({ source, pkg })
  }
  const packages = await writePackages(dist, candidates)
  console.log(`Restored ${packages.length} local package${packages.length === 1 ? '' : 's'}; reload Frogpond to use changes.`)
}

async function install(directories) {
  assert(directories.length > 0, 'Usage: pnpm run addons:install /path/to/built/package [...]')
  // Validate the whole requested batch before touching a working package.
  const candidates = []
  for (const directory of directories) {
    const source = path.resolve(directory)
    const pkg = await inspectPackage(source)
    assert(!candidates.some(item => item.pkg.id === pkg.id), `Duplicate package ID in install batch: ${pkg.id}`)
    candidates.push({ source, pkg })
  }
  await mkdir(store, { recursive: true })
  for (const { source, pkg } of candidates) {
    const target = path.join(store, pkg.id)
    assert(source !== target && !source.startsWith(target + path.sep), 'Install from a build directory outside the durable package store')
    const staged = path.join(store, `.install-${randomUUID()}`)
    try {
      await cp(source, staged, { recursive: true })
      const copy = await inspectPackage(staged)
      assert(copy.revision === pkg.revision, 'Package changed while copying; retry after its build finishes')
      await replaceDirectory(staged, target)
    } finally { await rm(staged, { recursive: true, force: true }) }
    console.log(`Installed ${pkg.name} (${pkg.id}) into the private local store.`)
  }
  if (await exists(path.join(dist, 'index.html'))) await restore()
  else console.log('Run pnpm run build to create Frogpond with these additions.')
}

async function main() {
  const [command, ...args] = process.argv.slice(2)
  if (command === 'install') await install(args)
  else if (command === 'restore') await restore()
  else if (command === 'remove') {
    assert(args.length === 1 && idPattern.test(args[0]), 'Usage: pnpm run addons:remove package.id')
    await rm(path.join(store, args[0]), { recursive: true, force: true })
    if (await exists(path.join(dist, 'index.html'))) await restore()
    console.log('Package removed; browser-saved settings and data are retained.')
  } else if (command === 'list') {
    if (!await exists(store)) { console.log('No local packages installed.'); return }
    for (const entry of await readdir(store)) {
      if (entry.startsWith('.')) continue
      const pkg = await inspectPackage(path.join(store, entry))
      console.log(`${pkg.id}\t${pkg.kind}\t${pkg.version}\t${pkg.revision.slice(0, 12)}`)
    }
  } else throw new Error('Use addons:install, addons:remove, addons:restore or addons:list.')
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(`Additions: ${error.message}`); process.exitCode = 1 })
