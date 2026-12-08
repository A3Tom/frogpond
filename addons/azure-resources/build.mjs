import { copyFile, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { build } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))
for (const name of ['source', 'plugin']) {
  const directory = path.join(root, name)
  const metadataFile = path.join(directory, 'frogpond.json')
  const metadata = JSON.parse(await readFile(metadataFile, 'utf8'))
  const outDir = path.join(root, 'dist', name)
  await build({
    configFile: false,
    root: directory,
    base: './',
    plugins: name === 'plugin' ? [vue()] : [],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      target: 'es2022',
      outDir,
      emptyOutDir: true,
      lib: { entry: path.join(directory, 'index.ts'), formats: ['es'], fileName: () => metadata.entry, cssFileName: 'style' },
      rollupOptions: { external: [] },
    },
  })
  await copyFile(metadataFile, path.join(outDir, 'frogpond.json'))
}
