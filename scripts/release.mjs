import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { assemblePackages } from './addons.mjs'
import { verifyExtension } from './verify-extension.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
// Keep this list explicit: releases never discover packages in the private store.
const bundledPackages = [
  { id: 'azure.devops', directory: 'addons/repository-activity/dist/azure-source' },
  { id: 'curated.links', directory: 'addons/curated-links/dist' },
  { id: 'fuzzy.finder', directory: 'addons/fuzzy-finder/dist' },
  { id: 'github.repositories', directory: 'addons/repository-activity/dist/github-source' },
  { id: 'local.repositories', directory: 'addons/repository-activity/dist/local-source' },
  { id: 'pipeline.activity', directory: 'addons/repository-activity/dist/pipelines-plugin' },
  { id: 'repository.activity', directory: 'addons/repository-activity/dist/plugin' },
]

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: 'inherit' })
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      if (code === 0) resolve()
      else reject(new Error(`${path.basename(command)} failed (${signal ?? code})`))
    })
  })
}

async function main() {
  const pnpmPath = process.env.npm_execpath
  assert(pnpmPath && process.env.npm_config_user_agent?.startsWith('pnpm/'), 'Run this script with pnpm run release')
  const pnpm = (...args) => /\.[cm]?js$/i.test(pnpmPath)
    ? run(process.execPath, [pnpmPath, ...args])
    : run(pnpmPath, args)
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
  const manifest = JSON.parse(await readFile(path.join(root, 'public/manifest.json'), 'utf8'))
  assert.match(manifest.version, /^\d+(?:\.\d+){0,3}$/, 'Use a numeric extension version for release filenames')
  assert.equal(pkg.version, manifest.version, 'Package and extension versions must match')
  assert.deepEqual(JSON.parse(await readFile(path.join(root, 'public/addons/catalog.json'), 'utf8')),
    { version: 1, packages: [] }, 'Keep the tracked public catalog empty')
  await run('python3', ['--version'])

  const staged = await mkdtemp(path.join(os.tmpdir(), 'frogpond-release-'))
  try {
    const core = path.join(staged, 'core')
    const bundled = path.join(staged, 'bundled')
    await pnpm('run', 'typecheck')
    // An isolated Vite build deliberately skips the personal build's restore step.
    await build({ root, configFile: path.join(root, 'vite.config.ts'), build: { outDir: core, emptyOutDir: true } })
    const verifiedCore = await verifyExtension(core)
    assert.deepEqual(verifiedCore.packages, [], 'Core release must contain no installed packages')

    await pnpm('--dir', 'addons/curated-links', 'run', 'build')
    await pnpm('--dir', 'addons/fuzzy-finder', 'run', 'build')
    await pnpm('--dir', 'addons/repository-activity', 'run', 'build')
    await cp(core, bundled, { recursive: true })
    const packages = await assemblePackages(bundled, bundledPackages.map(pkg => path.join(root, pkg.directory)))
    assert.deepEqual(packages.map(pkg => pkg.id), bundledPackages.map(pkg => pkg.id), 'Unexpected bundled package IDs')
    await verifyExtension(bundled)

    const archives = []
    for (const [variant, directory] of [['core', core], ['bundled', bundled]]) {
      const filename = `frogpond-${manifest.version}-${variant}.zip`
      const archive = path.join(staged, filename)
      await run('python3', [path.join(root, 'scripts/package-extension.py'), directory, archive])
      const hash = createHash('sha256').update(await readFile(archive)).digest('hex')
      archives.push({ filename, archive, hash })
    }

    // Publish only after both variants have built, verified, and archived successfully.
    const output = path.join(root, 'releases')
    await mkdir(output, { recursive: true })
    for (const { archive, filename } of archives) await cp(archive, path.join(output, filename))
    await writeFile(path.join(output, 'SHA256SUMS'), archives.map(({ hash, filename }) => `${hash}  ${filename}\n`).join(''))
    console.log(`Release artifacts written to ${output}:`)
    for (const { filename } of archives) console.log(`  ${filename}`)
    console.log('  SHA256SUMS')
  } finally {
    await rm(staged, { recursive: true, force: true })
  }
}

main().catch(error => { console.error(`Release failed: ${error.message}`); process.exitCode = 1 })
