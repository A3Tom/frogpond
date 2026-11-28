/** Convert Git's common remote formats into credential-free web links. */
export function remoteWebUrl(value) {
  if (typeof value !== 'string' || !value.trim() || /[\u0000-\u0020\\]/.test(value)) return null
  let candidate = value.trim()
  const scp = /^(?:[^/@:]+@)?([^/:]+):([^/].*)$/.exec(candidate)
  if (!candidate.includes('://') && scp) candidate = `ssh://${scp[1]}/${scp[2]}`
  let url
  try { url = new URL(candidate) } catch { return null }
  if (!['http:', 'https:', 'ssh:', 'git:'].includes(url.protocol) || !url.hostname || !url.pathname || url.pathname === '/') return null
  // SSH and Git transport ports do not normally serve a repository's website.
  const port = ['http:', 'https:'].includes(url.protocol) ? url.port : ''
  const host = url.hostname.toLowerCase()
  if (!/^[a-z0-9.-]+$/.test(host) || !host.includes('.')) return null
  const pathname = url.pathname.replace(/\/+$/, '').replace(/\.git$/i, '')
  if (!pathname || pathname === '/' || /(?:^|\/)\.\.(?:\/|$)/.test(pathname)) return null
  const scheme = ['http:', 'https:'].includes(url.protocol) ? url.protocol : 'https:'
  return `${scheme}//${host}${port ? `:${port}` : ''}${pathname}`
}
