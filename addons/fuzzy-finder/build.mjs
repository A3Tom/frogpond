import { copyFile, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import vue from '@vitejs/plugin-vue'

const root = fileURLToPath(new URL('.', import.meta.url))
const metadata = JSON.parse(await readFile(path.join(root, 'frogpond.json'), 'utf8'))
await build({
  configFile: false, root, base: './', plugins: [vue()],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    target: 'es2022', outDir: path.join(root, 'dist'), emptyOutDir: true,
    lib: { entry: path.join(root, 'index.ts'), formats: ['es'], fileName: () => metadata.entry, cssFileName: 'style' },
    rollupOptions: { external: [] },
  },
})
await copyFile(path.join(root, 'frogpond.json'), path.join(root, 'dist/frogpond.json'))
