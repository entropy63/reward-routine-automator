// Renders public/icons/icon.svg (32, 48, 128) and icon16.svg (16) to the PNGs
// the manifest lists, in headless Chrome so the result matches what the
// browser draws. Also writes a contact sheet of every size on light and dark
// toolbars to $HONEYCOMB_OUT/icons.png for a visual check.
//   node browser-checks/ui-icons.mjs
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'
import { mkdirSync, readFileSync } from 'node:fs'

const dir = fileURLToPath(new URL('../public/icons/', import.meta.url))
const out = process.env.HONEYCOMB_OUT || '/tmp/pw'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  args: ['--headless=new', '--no-sandbox'],
})
const page = await browser.newPage({ deviceScaleFactor: 1 })
const sources = { 16: 'icon16.svg', 32: 'icon.svg', 48: 'icon.svg', 128: 'icon.svg' }
for (const [size, file] of Object.entries(sources)) {
  const svg = readFileSync(dir + file, 'utf8')
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
  await page.locator('svg').screenshot({ path: `${dir}icon${size}.png`, omitBackground: true })
  console.log(`icon${size}.png from ${file}`)
}
const png = (size) => 'data:image/png;base64,' + readFileSync(`${dir}icon${size}.png`).toString('base64')
const row = (bg) => `<div class="row" style="background:${bg}">` +
  [128, 48, 32, 16].map((s) => `<img src="${png(s)}" width="${s}" height="${s}">`).join('') +
  `<img class="zoom" src="${png(16)}" width="64" height="64"></div>`
await page.setContent(`<style>body{margin:0}.row{display:flex;gap:18px;align-items:center;padding:14px}.zoom{image-rendering:pixelated}</style>${row('#f1f3f4')}${row('#35363a')}${row('#202124')}`)
await page.screenshot({ path: `${out}/icons.png`, fullPage: true })
await browser.close()
console.log(`contact sheet: ${out}/icons.png`)
