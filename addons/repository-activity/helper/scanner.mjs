import { execFile } from 'node:child_process'
import { lstat, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { remoteWebUrl } from './remotes.mjs'

const skipDirectories = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', '.next', '.nuxt', '.cache', 'vendor', 'target', '.venv', 'venv'])
const defaults = { timeoutMs: 7500, maxRepositories: 200, maxDirectories: 5000, maxFiles: 200000 }

function git(directory, args, signal, optional = false) {
  return new Promise((resolve, reject) => {
    execFile('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', directory, ...args], {
      encoding: 'utf8', signal, timeout: 2500, maxBuffer: 12 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_NOSYSTEM: '1' },
      windowsHide: true,
    }, (error, stdout) => {
      if (!error) resolve(stdout)
      else if (signal.aborted) reject(signal.reason)
      else if (optional && error.code === 1) resolve('')
      else reject(new Error(error.code === 'ENOENT' ? 'Git is not installed or is unavailable.' : 'Git could not read a repository.'))
    })
  })
}

async function details(directory, root, signal, limits, warn) {
  const [files, lastCommit, branch, status, remotes] = await Promise.all([
    git(directory, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], signal),
    git(directory, ['log', '-1', '--format=%cI'], signal).catch(error => { if (signal.aborted) throw error; return '' }),
    git(directory, ['symbolic-ref', '--short', '-q', 'HEAD'], signal, true),
    git(directory, ['status', '--porcelain=v1', '-z', '--untracked-files=normal'], signal),
    git(directory, ['config', '--get-regexp', '^remote\\..*\\.url$'], signal, true),
  ])
  let fileNames = [...new Set(files.split('\0').filter(Boolean))]
  if (fileNames.length > limits.maxFiles) { fileNames = fileNames.slice(0, limits.maxFiles); warn('A repository exceeded the file scan limit; its local timestamp may be incomplete.') }
  let latest = null
  const nested = []
  const checkedDirectories = new Map([[directory, Promise.resolve(true)]])
  function realDirectory(candidate) {
    let pending = checkedDirectories.get(candidate)
    if (!pending) {
      pending = (async () => {
        if (!await realDirectory(path.dirname(candidate))) return false
        const stat = await lstat(candidate)
        return stat.isDirectory() && !stat.isSymbolicLink()
      })()
      checkedDirectories.set(candidate, pending)
    }
    return pending
  }
  let cursor = 0
  // Bound filesystem pressure even for large working trees.
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (cursor < fileNames.length) {
      signal.throwIfAborted()
      const name = fileNames[cursor++]
      if (path.isAbsolute(name) || name.split('/').some(part => part === '..' || part === '.git')) continue
      const filename = path.join(directory, name)
      try {
        // lstat alone follows symlinks in parent components. A tracked directory
        // can have been replaced with a link since the last checkout.
        if (!await realDirectory(path.dirname(filename))) continue
        const stat = await lstat(filename)
        if (stat.isFile()) latest = Math.max(latest ?? 0, stat.mtimeMs)
        else if (stat.isDirectory()) nested.push(filename)
      } catch (error) {
        if (!['ENOENT', 'ENOTDIR'].includes(error.code)) warn('Some project files could not be inspected; local timestamps may be incomplete.')
      }
    }
  }))
  const rawRemotes = remotes.trim().split('\n').filter(Boolean).map(line => {
    const space = line.search(/\s/)
    return { name: line.slice(0, space), url: line.slice(space + 1).trim() }
  })
  const preferred = rawRemotes.find(item => item.name === 'remote.origin.url') ?? rawRemotes[0]
  const commit = lastCommit.trim()
  return {
    row: {
      id: directory, name: path.basename(directory), fullName: path.relative(root, directory) || path.basename(directory),
      remoteUrl: preferred ? remoteWebUrl(preferred.url) : null, localPath: directory,
      lastActivityAt: latest === null ? null : new Date(latest).toISOString(),
      lastCommitAt: Number.isNaN(Date.parse(commit)) ? null : new Date(commit).toISOString(),
      branch: branch.trim() || null, dirty: Boolean(status),
    }, nested,
  }
}

/** A bounded, read-only snapshot. No fetch, Git mutation, file contents, or daemon. */
export async function scanRepositories(requestedRoot, options = {}) {
  if (typeof requestedRoot !== 'string' || !path.isAbsolute(requestedRoot) || requestedRoot.length > 4096 || requestedRoot.includes('\0')) throw new Error('Choose an existing repositories directory.')
  let root
  try {
    const stat = await lstat(requestedRoot)
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error()
    root = await realpath(requestedRoot)
  } catch { throw new Error('The repositories directory could not be read.') }
  const limits = { ...defaults, ...options }
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(new Error('Scan deadline reached.')), limits.timeoutMs)
  const signal = controller.signal
  const repositories = []
  const notices = new Set()
  const warn = message => notices.add(message)
  const queue = [root]
  const visited = new Set()
  let directories = 0
  let gitMissing = false
  try {
    while (queue.length) {
      signal.throwIfAborted()
      if (++directories > limits.maxDirectories) { warn('The directory scan limit was reached. Choose a narrower repositories directory.'); break }
      if (repositories.length >= limits.maxRepositories) { warn('The repository scan limit was reached. Choose a narrower repositories directory.'); break }
      const directory = queue.shift()
      if (visited.has(directory)) continue
      visited.add(directory)
      let entries
      try {
        const stat = await lstat(directory)
        if (!stat.isDirectory() || stat.isSymbolicLink()) continue
        entries = await readdir(directory, { withFileTypes: true })
      } catch { warn('Some directories could not be read.'); continue }
      if (entries.some(entry => entry.name === '.git' && (entry.isDirectory() || entry.isFile()))) {
        try {
          const { row, nested } = await details(directory, root, signal, limits, warn)
          repositories.push(row)
          // Git stops at embedded repos and returns submodules as directory paths.
          queue.push(...nested)
        } catch (error) {
          if (signal.aborted) throw error
          if (error.message.includes('not installed')) { gitMissing = true; break }
          warn('A repository could not be inspected. Its results were skipped.')
        }
      } else {
        for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
          if (entry.isDirectory() && !skipDirectories.has(entry.name)) queue.push(path.join(directory, entry.name))
        }
      }
    }
  } catch (error) {
    if (!signal.aborted) throw error
    warn('The scan time limit was reached. Results are partial; choose a narrower repositories directory.')
  } finally { clearTimeout(timeout) }
  if (gitMissing) throw new Error('Git is not installed or is unavailable.')
  repositories.sort((a, b) => (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? '') || a.fullName.localeCompare(b.fullName))
  // Browser-native messages must remain below 1 MiB, including JSON overhead.
  while (Buffer.byteLength(JSON.stringify(repositories), 'utf8') > 700000) { repositories.pop(); warn('The result size limit was reached. Choose a narrower repositories directory.') }
  return { version: 1, kind: 'local', repositories, scannedAt: new Date().toISOString(), notices: [...notices] }
}
