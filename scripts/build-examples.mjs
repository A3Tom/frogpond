import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import { copyFile, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const names = ['demo-source', 'demo-items', 'demo-summary', 'pinned-links']
const requested = process.argv.slice(2)
for (const name of requested) if (!names.includes(name)) throw new Error(`Unknown example: ${name}`)
for (const name of requested.length ? requested : names) {
  const directory = path.join(root, 'examples', name)
  const metadata = JSON.parse(await readFile(path.join(directory, 'frogpond.json'), 'utf8'))
  await build({
    configFile: false,
    root: directory,
    base: './',
    plugins: [vue()],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      target: 'es2022',
      outDir: path.join(directory, 'dist'),
      emptyOutDir: true,
      lib: { entry: path.join(directory, 'index.ts'), formats: ['es'], fileName: () => metadata.entry },
      // Each plugin bundles a private Vue runtime; the source has no runtime dependency.
      rollupOptions: { external: [] },
    },
  })
  await copyFile(path.join(directory, 'frogpond.json'), path.join(directory, 'dist', 'frogpond.json'))
}
