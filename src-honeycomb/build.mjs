// Builds the extension into dist/: bundles the worker and the two pages with
// esbuild, copies public/, and (with --zip) packs a release archive.
import { build, context } from 'esbuild'
import { cpSync, mkdirSync, rmSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const watch = process.argv.includes('--watch')
const zip = process.argv.includes('--zip')
const options = {
  entryPoints: {
    background: 'src/background/index.ts',
    popup: 'src/ui/popup.ts',
    dashboard: 'src/ui/dashboard.ts',
  },
  outdir: 'dist',
  bundle: true,
  format: 'esm',
  target: 'chrome116',
  // Page functions are serialized with toString() and injected; esbuild must
  // not wrap them in helpers (keepNames would) or rename across scopes.
  keepNames: false,
  minify: false,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
}

rmSync('dist', { recursive: true, force: true })
mkdirSync('dist', { recursive: true })
cpSync('public', 'dist', { recursive: true })

if (watch) {
  const ctx = await context(options)
  await ctx.watch()
} else {
  await build(options)
  if (zip) {
    const { version } = JSON.parse(readFileSync('public/manifest.json', 'utf8'))
    const name = `Reward Routine Automator — Honeycomb V${version}.zip`
    execFileSync('zip', ['-qr', `../${name}`, '.'], { cwd: 'dist' })
    console.log(`packed ${name}`)
  }
}
