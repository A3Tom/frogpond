import assert from 'node:assert/strict'
import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { inspectPackage } from './addons.mjs'

// Validate the actual production artifact that Chrome and Edge will load.
const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const defaultDist = path.join(projectRoot, 'dist')

async function filesBelow(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const results = await Promise.all(entries.map(async (entry) => {
    const target = path.join(directory, entry.name)
    return entry.isDirectory() ? filesBelow(target) : [target]
  }))
  return results.flat()
}

export async function verifyExtension(directory = defaultDist) {
  const dist = path.resolve(directory)
  async function localAsset(relativePath) {
    assert(typeof relativePath === 'string' && relativePath.length > 0, 'Missing asset path')
    assert(!/^(?:[a-z]+:|\/\/)/i.test(relativePath), `Remote asset: ${relativePath}`)
    const absolutePath = path.resolve(dist, relativePath)
    assert(absolutePath.startsWith(`${dist}${path.sep}`), `Asset escapes dist: ${relativePath}`)
    const details = await stat(absolutePath)
    assert(details.isFile() && details.size > 0, `Missing or empty asset: ${relativePath}`)
    return absolutePath
  }

  const manifest = JSON.parse(await readFile(path.join(dist, 'manifest.json'), 'utf8'))
  assert.equal(manifest.manifest_version, 3, 'Use Manifest V3')
  assert.equal(manifest.chrome_url_overrides?.newtab, 'index.html', 'Missing new-tab override')
  assert.match(manifest.content_security_policy?.extension_pages ?? '', /script-src 'self'/)
  assert(!/unsafe-eval|unsafe-inline|https?:/i.test(manifest.content_security_policy.extension_pages), 'Unsafe script policy')
  assert.deepEqual(manifest.permissions, ['nativeMessaging'], 'Keep required browser API access limited to the local repository helper')
  assert.deepEqual(manifest.optional_permissions, ['history', 'favicon'], 'Only curated link page details need optional browser API access')
  assert.deepEqual(manifest.host_permissions, ['https://api.github.com/*', 'https://dev.azure.com/*'], 'Keep service access limited to the GitHub and Azure DevOps APIs')

  for (const size of ['16', '32', '48', '128']) {
    const icon = await readFile(await localAsset(manifest.icons?.[size]))
    assert.equal(icon.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${size}px icon must be PNG`)
    assert.equal(icon.readUInt32BE(16), Number(size), `Wrong icon width for ${size}`)
    assert.equal(icon.readUInt32BE(20), Number(size), `Wrong icon height for ${size}`)
  }

  const html = await readFile(await localAsset(manifest.chrome_url_overrides.newtab), 'utf8')
  assert.match(html, /<title>[^<]+<\/title>/, 'The new tab needs a page title')
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  assert(scripts.length > 0, 'No application script found')
  for (const [, attributes, inlineCode] of scripts) {
    assert.equal(inlineCode.trim(), '', 'Inline scripts conflict with extension CSP')
    const source = attributes.match(/\bsrc=["']([^"']+)["']/i)?.[1]
    assert(source, 'Application scripts must have a local src')
    await localAsset(source)
  }
  const styles = [...html.matchAll(/<link\b[^>]*\brel=["']stylesheet["'][^>]*>/gi)]
  assert(styles.length > 0, 'No application stylesheet found')
  for (const [tag] of styles) {
    await localAsset(tag.match(/\bhref=["']([^"']+)["']/i)?.[1])
  }

  const files = await filesBelow(dist)
  const catalog = JSON.parse(await readFile(await localAsset('addons/catalog.json'), 'utf8'))
  assert.equal(catalog.version, 1, 'Unsupported local package catalog')
  assert(Array.isArray(catalog.packages), 'Invalid local package catalog')
  const packageIds = new Set()
  for (const pkg of catalog.packages) {
    assert(!packageIds.has(pkg.id), 'Duplicate installed package ID')
    packageIds.add(pkg.id)
    assert.equal(pkg.path, `addons/${pkg.id}/`, 'Invalid installed package path')
    const inspected = await inspectPackage(path.join(dist, pkg.path))
    assert.deepEqual(pkg, inspected, `Installed package differs from catalog: ${pkg.id}`)
  }
  for (const file of files.filter((entry) => entry.endsWith('.js'))) {
    const source = await readFile(file, 'utf8')
    assert(!/\beval\s*\(|\bnew\s+Function\s*\(/.test(source), `Dynamic evaluation in ${path.relative(dist, file)}`)
  }
  const photos = files.filter((entry) => /\.(?:avif|jpe?g|webp)$/i.test(entry))
  assert(photos.length > 0, 'No bundled background photos found')
  console.log(`Extension verified: Manifest V3, local scripts/styles, 4 icons, ${photos.length} bundled photos, ${packageIds.size} local packages.`)
  return { manifest, packages: catalog.packages, photoCount: photos.length }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  Promise.resolve().then(() => {
    assert(args.length <= 1, 'Usage: node scripts/verify-extension.mjs [extension-directory]')
    return verifyExtension(args[0])
  }).catch(error => {
    console.error(`Extension verification failed: ${error.message}`)
    console.error('Run pnpm run build to produce and verify the extension artifact.')
    process.exitCode = 1
  })
}
