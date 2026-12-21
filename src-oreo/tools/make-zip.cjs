// Build the release zip: "Reward Routine Automator — Oreo V<version>.zip" with
// the contents of dist/ at its root (manifest.json beside the updater/ folder).
// Run `npm run build` first (the `zip` npm script does both). Uses the system
// zip (macOS/Linux) or PowerShell's Compress-Archive (Windows) — no new dependency.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
if (!fs.existsSync(path.join(dist, 'manifest.json'))) throw Error('dist/manifest.json missing: run npm run build first');
// The updater folder ships inside the zip, beside manifest.json (vite copies it from public/ if present; ensure it).
fs.cpSync(path.join(root, 'updater'), path.join(dist, 'updater'), { recursive: true });
const out = path.resolve(root, '..', `Reward Routine Automator \u2014 Oreo V${version}.zip`);
fs.rmSync(out, { force: true });
if (process.platform === 'win32') {
  execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${dist}\\*' -DestinationPath '${out}'`], { stdio: 'inherit' });
} else {
  execFileSync('zip', ['-qr', out, '.'], { cwd: dist, stdio: 'inherit' });
}
console.log(out);
