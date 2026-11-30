import { copyFile, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import vue from '@vitejs/plugin-vue'

const root = fileURLToPath(new URL('.', import.meta.url))
const packages = ['github-source', 'local-source', 'azure-source', 'plugin', 'pipelines-plugin']
const requested = process.argv.slice(2)
for (const name of requested) if (!packages.includes(name)) throw new Error(`Unknown repository package: ${name}`)
for (const name of requested.length ? requested : packages) {
  const directory = path.join(root, name)
  const metadata = JSON.parse(await readFile(path.join(directory, 'frogpond.json'), 'utf8'))
  const outDir = path.join(root, 'dist', name)
  await build({
    configFile: false, root: directory, base: './', plugins: [vue()],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      target: 'es2022', outDir, emptyOutDir: true,
      lib: { entry: path.join(directory, 'index.ts'), formats: ['es'], fileName: () => metadata.entry, cssFileName: 'style' },
      rollupOptions: { external: [] },
    },
  })
  await copyFile(path.join(directory, 'frogpond.json'), path.join(outDir, 'frogpond.json'))
}
