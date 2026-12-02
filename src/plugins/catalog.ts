import type { Catalog, InstalledPackage, InstalledSource, SourceInstance, SourceModule } from './sdk'

function localPath(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[\w.-]+\/)*[\w.-]+\/?$/.test(value) && !value.split('/').some(part => part === '..' || part === '.')
}
export function parseCatalog(value: unknown): Catalog {
  const catalog = value as Catalog
  if (!catalog || catalog.version !== 1 || !Array.isArray(catalog.packages)) throw new Error('The local package catalog is incompatible.')
  const ids = new Set<string>()
  for (const pkg of catalog.packages) {
    if (!pkg || !/^[a-z0-9][a-z0-9._-]*$/.test(pkg.id) || ids.has(pkg.id)) throw new Error('The local package catalog contains an invalid or duplicate ID.')
    ids.add(pkg.id)
    if (pkg.apiVersion !== 1 || !pkg.name || typeof pkg.version !== 'string' || typeof pkg.revision !== 'string' || !pkg.revision) throw new Error(`Package ${pkg.id} has incompatible metadata.`)
    if (pkg.path !== `addons/${pkg.id}/` || !localPath(pkg.entry) || pkg.styles?.some(style => !localPath(style))) throw new Error(`Package ${pkg.id} has an invalid local path.`)
    if (pkg.kind === 'plugin') {
      if (!pkg.views || (!pkg.views.panel && !pkg.views.widget)) throw new Error(`Plugin ${pkg.id} has no display view.`)
      if (pkg.icon !== undefined && pkg.icon !== 'repository' && pkg.icon !== 'links' && pkg.icon !== 'pipelines' && pkg.icon !== 'search') throw new Error(`Plugin ${pkg.id} has an unsupported launcher icon.`)
      if (pkg.views.panel?.presentation !== undefined && !['drawer', 'dialog'].includes(pkg.views.panel.presentation)) throw new Error(`Plugin ${pkg.id} has an unsupported panel presentation.`)
      if (pkg.searchable !== undefined && typeof pkg.searchable !== 'boolean') throw new Error(`Plugin ${pkg.id} has an invalid search declaration.`)
      for (const kind of ['panel', 'widget'] as const) {
        const view = pkg.views[kind]
        if (view && (!Array.isArray(view.positions) || !view.positions.length || view.positions.some(side => !(kind === 'panel' ? ['left', 'right'] : ['left', 'right', 'clock']).includes(side)) || !Array.isArray(view.sizes) || !view.sizes.length || view.sizes.some(size => !(kind === 'panel' ? ['regular', 'wide'] : ['compact', 'regular']).includes(size)))) throw new Error(`Plugin ${pkg.id} has invalid view options.`)
      }
      if (pkg.requires && (!Array.isArray(pkg.requires) || pkg.requires.some(req => !req.sourceId || !req.capability))) throw new Error(`Plugin ${pkg.id} has invalid source requirements.`)
      if (pkg.defaultConnections !== undefined && pkg.defaultConnections !== 'all') throw new Error(`Plugin ${pkg.id} has an unsupported default connection selection.`)
    } else if (pkg.kind === 'data-source') {
      if (!Array.isArray(pkg.capabilities) || !pkg.capabilities.length || pkg.capabilities.some(c => typeof c !== 'string') || !Array.isArray(pkg.fields)) throw new Error(`Source ${pkg.id} has invalid capabilities or fields.`)
      const keys = new Set<string>()
      for (const field of pkg.fields) {
        if (!/^[\w.-]+$/.test(field.key) || !field.label || !['text', 'url', 'secret'].includes(field.type) || keys.has(field.key)) throw new Error(`Source ${pkg.id} has invalid setup fields.`)
        keys.add(field.key)
      }
    } else throw new Error('Unknown local package kind.')
  }
  return catalog
}
export async function loadCatalog(): Promise<Catalog> {
  const response = await fetch(new URL('addons/catalog.json', document.baseURI), { cache: 'no-store' })
  if (!response.ok) throw new Error('Local packages could not be read. Restore the local catalog and reload Frogpond.')
  return parseCatalog(await response.json())
}
export function packageUrl(pkg: InstalledPackage, relative: string): string {
  return new URL(pkg.path + relative, document.baseURI).href
}
export async function importPackage(pkg: InstalledPackage): Promise<unknown> {
  // Files are already compiled, local extension resources. Never transform into a core import.
  const url = `${packageUrl(pkg, pkg.entry)}?revision=${encodeURIComponent(pkg.revision)}`
  return import(/* @vite-ignore */ url)
}
const sourceInstances = new Map<string, Promise<SourceInstance>>()
export function loadSource(source: InstalledSource): Promise<SourceInstance> {
  const key = `${source.id}:${source.revision}`
  let pending = sourceInstances.get(key)
  if (!pending) {
    pending = (async () => {
      const module = await importPackage(source) as SourceModule
      if (typeof module.createSource !== 'function') throw new Error(`${source.name} does not export createSource().`)
      const instance = await module.createSource()
      if (typeof instance?.connect !== 'function' || typeof instance.query !== 'function') throw new Error(`${source.name} does not implement the source contract.`)
      return instance
    })()
    sourceInstances.set(key, pending)
    pending.catch(() => sourceInstances.delete(key))
  }
  return pending
}
