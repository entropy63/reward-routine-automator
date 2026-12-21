import { defineManifest } from '@crxjs/vite-plugin'

// The fifth build's identity (ADR-021). A new name and a cyan tile set it apart
// from the blue bolt (src-cupcake), amber bolt (src-donut), mauve cat
// (src-eclair — Eclair) and rose paw (src-froyo — Froyo) so the toolbar can
// hold all five at once. Same permissions and host list as Froyo — this build
// adds no new capability, only a new UI and a rebuilt engine.
export default defineManifest({
  manifest_version: 3,
  name: 'Reward Routine Automator — Gingerbread',
  // Version history (6.6.7 → 6.9.10) lives in src-gingerbread/CHANGELOG.md, newest first.
  version: '6.12.0',
  description:
    'Automatically perform Bing searches with realistic typing and dynamic intervals, and open daily sets on the Rewards dashboard.',
  // "downloads" is the one permission the fifth build adds (6.3.2): the
  // Developer-Option Rewards-API probe saves its capture report as a JSON
  // file in the Downloads folder. Nothing else uses it — document it in
  // docs/extension/manifest.md with the rest of the deferred 6.x paperwork.
  permissions: ['tabs', 'storage', 'scripting', 'alarms', 'notifications', 'downloads'],
  // The probe's fetch/XHR hook: a MAIN-world script at document_start, the
  // only way to wrap fetch before the Rewards app makes its initial
  // authenticated API calls. Dormant on every page whose URL lacks
  // ?meowprobe=1 (one regex test) — the routine's own rewards tabs are
  // untouched.
  content_scripts: [
    {
      matches: ['https://rewards.bing.com/*'],
      js: ['src/content/api-logger.ts'],
      run_at: 'document_start',
      world: 'MAIN',
    },
  ],
  host_permissions: [
    'https://*.bing.com/*',
    'https://uselessfacts.jsph.pl/*',
    'https://trends.google.com/*',
    'https://en.wikipedia.org/*',
    'https://picsum.photos/*',
    'https://*.picsum.photos/*',
    'https://*.thecatapi.com/*',
  ],
  background: {
    service_worker: 'src/background/index.ts',
    type: 'module',
  },
  // Opt-in keyboard shortcuts (6.12.0): Chrome registers the keys always; the
  // worker ignores them until Settings > Keyboard shortcuts is on. Keys can be
  // rebound at chrome://extensions/shortcuts.
  commands: {
    'run-routine': {
      suggested_key: { default: 'Alt+Shift+R' },
      description: 'Run the routine',
    },
    'stop-routine': {
      suggested_key: { default: 'Alt+Shift+X' },
      description: 'Stop the running routine',
    },
  },
  action: {
    default_title: 'Reward Routine Automator — Gingerbread',
    default_popup: 'index.html',
  },
  icons: {
    16: 'icons/icon16.png',
    32: 'icons/icon32.png',
    48: 'icons/icon48.png',
    128: 'icons/icon128.png',
  },
  // The confirm dialog and the full-screen dashboard (6.4.0) are opened as
  // their own tabs by the worker, so they must be reachable as resources. The
  // dashboard also carries the routine's finish overlay (6.8.0), which
  // replaced the old routine-done.html.
  web_accessible_resources: [
    {
      resources: ['confirm.html', 'dashboard.html'],
      matches: ['<all_urls>'],
    },
  ],
})
