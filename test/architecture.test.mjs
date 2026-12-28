import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

// Inspect the same static and dynamic imports that the bundler resolves.
test('the UI, local queue worker and edge service only share modules through shared/', async () => {
  const { metafile } = await build({
    entryPoints: ['frontend/main.js', 'backend/room/worker.js', 'backend/test-site.js'],
    outdir: 'dist',
    bundle: true,
    format: 'esm',
    packages: 'external',
    metafile: true,
    write: false,
  })
  function layer(path) {
    if (path.startsWith('backend/room/')) return 'room'
    return path.split('/')[0]
  }
  for (const [file, { imports }] of Object.entries(metafile.inputs)) {
    for (const dependency of imports) {
      if (dependency.external) continue
      const target = layer(dependency.path)
      assert.ok(target === 'shared' || target === layer(file), file + ' imports ' + dependency.path)
    }
  }
})
