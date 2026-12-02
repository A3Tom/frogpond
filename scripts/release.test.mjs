import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { assemblePackages, inspectPackage, validateMetadata } from './addons.mjs'
import { verifyExtension } from './verify-extension.mjs'

const execute = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))

test('package metadata supports search providers and centered dialogs without accepting malformed declarations', () => {
  const metadata = { id: 'search.provider', name: 'Search', version: '1', apiVersion: 1, kind: 'plugin', entry: 'index.js',
    searchable: true, views: { panel: { sizes: ['regular'], positions: ['right'], presentation: 'dialog' } } }
  assert.equal(validateMetadata(metadata).searchable, true)
  assert.throws(() => validateMetadata({ ...metadata, searchable: 'yes' }), /search declaration/)
  assert.throws(() => validateMetadata({ ...metadata, views: { panel: { ...metadata.views.panel, presentation: 'floating' } } }), /panel presentation/)
})

async function temporaryDirectory(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'frogpond-release-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}

async function packageAt(directory, id) {
  await mkdir(directory, { recursive: true })
  await writeFile(path.join(directory, 'frogpond.json'), JSON.stringify({
    id, name: id, version: '1.0.0', apiVersion: 1, kind: 'plugin', entry: 'index.js',
    views: { panel: { sizes: ['regular'], positions: ['right'] } },
  }))
  await writeFile(path.join(directory, 'index.js'), 'export function createPlugin() { return {} }\n')
  return directory
}

async function extensionAt(directory) {
  await mkdir(directory, { recursive: true })
  await cp(path.join(root, 'public', 'manifest.json'), path.join(directory, 'manifest.json'))
  await cp(path.join(root, 'public', 'icons'), path.join(directory, 'icons'), { recursive: true })
  await mkdir(path.join(directory, 'backgrounds'))
  await cp(path.join(root, 'public', 'backgrounds', 'CREDITS.md'), path.join(directory, 'backgrounds', 'CREDITS.md'))
  await writeFile(path.join(directory, 'backgrounds', 'photo.jpg'), 'Bundled photograph fixture')
  await writeFile(path.join(directory, 'index.html'), '<title>Frogpond</title><script src="main.js"></script><link rel="stylesheet" href="style.css">')
  await writeFile(path.join(directory, 'main.js'), 'export const application = true\n')
  await writeFile(path.join(directory, 'style.css'), 'body { margin: 0 }\n')
  await assemblePackages(directory, [])
  return directory
}

test('explicit assembly includes only selected packages and leaves personal output/store intact', async t => {
  const directory = await temporaryDirectory(t)
  const personal = await packageAt(path.join(directory, '.frogpond-addons', 'packages', 'private.notes'), 'private.notes')
  const personalOutput = path.join(directory, 'dist')
  await mkdir(personalOutput)
  await writeFile(path.join(personalOutput, 'index.html'), 'Personal build')
  await writeFile(path.join(personal, 'private-data.txt'), 'Retain private package data')
  const before = await inspectPackage(personal)
  const selected = await packageAt(path.join(directory, 'sources', 'selected'), 'public.links')
  await packageAt(path.join(directory, 'sources', 'unselected'), 'unselected.example')
  const target = await extensionAt(path.join(directory, 'release'))

  const packages = await assemblePackages(target, [selected])

  assert.deepEqual(packages.map(pkg => pkg.id), ['public.links'])
  assert.deepEqual(await readdir(path.join(target, 'addons')), ['catalog.json', 'public.links'])
  const catalog = JSON.parse(await readFile(path.join(target, 'addons', 'catalog.json'), 'utf8'))
  assert.deepEqual(catalog, { version: 1, packages })
  assert.deepEqual(await inspectPackage(path.join(target, 'addons', 'public.links')), packages[0])
  assert.deepEqual(await inspectPackage(personal), before)
  assert.equal(await readFile(path.join(personalOutput, 'index.html'), 'utf8'), 'Personal build')
})

test('assembly rejects duplicate IDs and invalid packages without replacing a usable catalog', async t => {
  const directory = await temporaryDirectory(t)
  const target = await extensionAt(path.join(directory, 'release'))
  const good = await packageAt(path.join(directory, 'good'), 'public.links')
  await assemblePackages(target, [good])
  const original = await readFile(path.join(target, 'addons', 'catalog.json'), 'utf8')
  const duplicate = await packageAt(path.join(directory, 'duplicate'), 'public.links')

  await assert.rejects(assemblePackages(target, [good, duplicate]), /Duplicate package ID/)
  assert.equal(await readFile(path.join(target, 'addons', 'catalog.json'), 'utf8'), original)

  const invalid = await packageAt(path.join(directory, 'invalid'), 'broken.package')
  await rm(path.join(invalid, 'index.js'))
  await assert.rejects(assemblePackages(target, [good, invalid]), /Missing package resource/)
  assert.equal(await readFile(path.join(target, 'addons', 'catalog.json'), 'utf8'), original)
  assert.deepEqual(await readdir(path.join(target, 'addons')), ['catalog.json', 'public.links'])
  assert(!(await readdir(target)).some(name => name.startsWith('.addons-staging-')))
})

test('a replacement assembly removes stale packages and an empty selection creates a core catalog', async t => {
  const directory = await temporaryDirectory(t)
  const target = await extensionAt(path.join(directory, 'release'))
  const first = await packageAt(path.join(directory, 'first'), 'public.first')
  const second = await packageAt(path.join(directory, 'second'), 'public.second')
  await assemblePackages(target, [second, first])
  const catalog = JSON.parse(await readFile(path.join(target, 'addons', 'catalog.json'), 'utf8'))
  assert.deepEqual(catalog.packages.map(pkg => pkg.id), ['public.first', 'public.second'])

  await assemblePackages(target, [second])
  assert.deepEqual(await readdir(path.join(target, 'addons')), ['catalog.json', 'public.second'])
  await assemblePackages(target, [])
  assert.deepEqual(await readdir(path.join(target, 'addons')), ['catalog.json'])
  assert.deepEqual(JSON.parse(await readFile(path.join(target, 'addons', 'catalog.json'), 'utf8')), { version: 1, packages: [] })
})

test('the existing restore CLI still restores the durable store and retains its source', async t => {
  const directory = await temporaryDirectory(t)
  await mkdir(path.join(directory, 'scripts'))
  const installer = path.join(directory, 'scripts', 'addons.mjs')
  await cp(path.join(root, 'scripts', 'addons.mjs'), installer)
  const personal = await packageAt(path.join(directory, '.frogpond-addons', 'packages', 'private.notes'), 'private.notes')
  const before = await inspectPackage(personal)
  const target = await extensionAt(path.join(directory, 'dist'))

  await execute(process.execPath, [installer, 'restore'], { cwd: directory })

  assert.deepEqual(await inspectPackage(path.join(target, 'addons', 'private.notes')), before)
  assert.deepEqual(await inspectPackage(personal), before)
})

test('the verifier accepts an explicit artifact directory and rejects assets escaping it', async t => {
  const directory = await temporaryDirectory(t)
  const target = await extensionAt(path.join(directory, 'release'))
  const pkg = await packageAt(path.join(directory, 'package'), 'public.links')
  await assemblePackages(target, [pkg])

  const result = await verifyExtension(target)
  assert.equal(result.manifest.manifest_version, 3)
  assert.deepEqual(result.packages.map(item => item.id), ['public.links'])
  assert.equal(result.photoCount, 1)

  await writeFile(path.join(target, 'index.html'), '<title>Frogpond</title><script src="../outside.js"></script><link rel="stylesheet" href="style.css">')
  await assert.rejects(verifyExtension(target), /Asset escapes dist/)
})

test('the verifier allows the Azure DevOps API and rejects broader service host access', async t => {
  const directory = await temporaryDirectory(t)
  const target = await extensionAt(path.join(directory, 'release'))
  const result = await verifyExtension(target)
  assert(result.manifest.host_permissions.includes('https://dev.azure.com/*'))

  const manifest = { ...result.manifest, host_permissions: ['https://*/*'] }
  await writeFile(path.join(target, 'manifest.json'), JSON.stringify(manifest))
  await assert.rejects(verifyExtension(target), /Keep service access limited/)
})

test('ZIP packaging is reproducible, keeps the manifest at root and preserves file contents', async t => {
  const directory = await temporaryDirectory(t)
  const target = await extensionAt(path.join(directory, 'release'))
  const first = path.join(directory, 'first.zip')
  const second = path.join(directory, 'second.zip')
  const packager = path.join(root, 'scripts', 'package-extension.py')

  await execute('python3', [packager, target, first])
  await utimes(path.join(target, 'index.html'), new Date('2001-02-03'), new Date('2001-02-03'))
  await chmod(path.join(target, 'index.html'), 0o700)
  await execute('python3', [packager, target, second])

  assert.deepEqual(await readFile(first), await readFile(second))
  await execute('python3', ['-c', [
    'import pathlib, sys, zipfile',
    'source = pathlib.Path(sys.argv[1])',
    'with zipfile.ZipFile(sys.argv[2]) as archive:',
    '    assert archive.testzip() is None',
    '    assert "manifest.json" in archive.namelist()',
    '    assert len({item.date_time for item in archive.infolist()}) == 1',
    '    assert len({item.external_attr for item in archive.infolist()}) == 1',
    '    expected = {item.relative_to(source).as_posix() for item in source.rglob("*") if item.is_file()}',
    '    assert set(archive.namelist()) == expected',
    '    for name in archive.namelist():',
    '        assert archive.read(name) == (source / name).read_bytes()',
  ].join('\n'), target, first])
})

test('ZIP packaging rejects symlinks instead of including files outside the artifact', async t => {
  const directory = await temporaryDirectory(t)
  const target = await extensionAt(path.join(directory, 'release'))
  await writeFile(path.join(directory, 'private.txt'), 'Private fixture')
  await symlink(path.join(directory, 'private.txt'), path.join(target, 'private.txt'))

  await assert.rejects(execute('python3', [
    path.join(root, 'scripts', 'package-extension.py'), target, path.join(directory, 'release.zip'),
  ]), error => /symlink/i.test(error.stderr))
})
