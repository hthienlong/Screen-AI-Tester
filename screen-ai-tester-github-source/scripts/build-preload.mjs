import { build } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

await build({
  configFile: false,
  logLevel: 'silent',
  build: {
    outDir: path.resolve(projectRoot, 'dist/electron/preload'),
    emptyOutDir: true,
    sourcemap: true,
    target: 'node22',
    minify: false,
    lib: {
      entry: path.resolve(projectRoot, 'src/preload/preload.ts'),
      formats: ['cjs'],
      fileName: () => 'preload.js',
    },
    rollupOptions: {
      external: ['electron'],
    },
  },
});

console.log('Bundled sandbox-safe preload script -> dist/electron/preload/preload.js');
