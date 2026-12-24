import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts'
import { OPEN_KEY, SECTION_IDS, SECTION_TITLE, parseOpen, serializeOpen, summarize } from '../src/popup/views/settings-sections.ts'

const source = readFileSync(new URL('../src/popup/views/Settings.tsx', import.meta.url), 'utf8')

test('eight sections, each with a title and a non-empty summary at the defaults', () => {
  assert.equal(SECTION_IDS.length, 8)
  assert.equal(new Set(SECTION_IDS).size, 8)
  for (const id of SECTION_IDS) {
    assert.ok(SECTION_TITLE[id].length > 0)
    assert.ok(summarize(id, DEFAULT_SETTINGS).length > 0, id)
  }
})

test('summaries follow the settings', () => {
  assert.match(summarize('automatic', { ...DEFAULT_SETTINGS, startupEnabled: false, scheduledRunEnabled: false, quietHoursEnabled: false }), /Manual runs only/)
  assert.match(summarize('automatic', { ...DEFAULT_SETTINGS, scheduledRunEnabled: true, scheduledRunTime: '21:05' }), /Daily 9:05 PM/)
  assert.match(summarize('controls', { ...DEFAULT_SETTINGS, mouseEscapeEnabled: true }), /Mouse escape on/)
  assert.match(summarize('tasks', { ...DEFAULT_SETTINGS, keepEarningMaxTiles: 0 }), /Keep earning all/)
  assert.match(summarize('advanced', { ...DEFAULT_SETTINGS, developerOptionsEnabled: false, experimentalFeatures: false }), /off/)
})

test('open state: starts closed, survives junk, drops unknown ids, keeps canonical order', () => {
  assert.deepEqual(parseOpen(null), [])
  assert.deepEqual(parseOpen('not json'), [])
  assert.deepEqual(parseOpen('{"a":1}'), [])
  assert.deepEqual(parseOpen('["goals","bogus","appearance"]'), ['appearance', 'goals'])
  assert.equal(serializeOpen(['goals', 'appearance']), '["appearance","goals"]')
  assert.equal(OPEN_KEY, 'oreo.settingsOpen')
})

test('every section is rendered, and the mouse-escape header is exempt from the troll', () => {
  for (const id of SECTION_IDS) assert.ok(source.includes(`section('${id}'`), id)
  assert.match(source, /section\('controls'[\s\S]*?\), true\)\}/)
  assert.match(source, /label="Escape the mouse"[^>]*noEscape/)
})

test('no setting a person could change before has been dropped from the tab', () => {
  const keys = ['accentColor', 'animationsEnabled', 'appearance', 'background', 'backgroundBrightness', 'bonusDefaultSearchPts', 'bonusLevelUpPts', 'bottomBarBackground',
    'closeTabsAfterClaim', 'closeTabsAfterDailySet', 'closeTabsAfterImageSearch', 'closeTabsAfterKeepEarning', 'closeTabsAfterManualRun', 'closeTabsAfterSearch',
    'confirmBeforeRoutine', 'dailySetMaxTiles', 'defaultSearchBing', 'developerOptionsEnabled', 'experimentalFeatures', 'hiddenSections', 'keepEarningMaxTiles',
    'keepPinnedTabs', 'lowPowerMode', 'maxDelaySec', 'minDelaySec', 'mouseEscapeEnabled', 'popupHeight', 'prowlMaxIntervalMin', 'prowlMinIntervalMin', 'querySourceOrder',
    'quietHoursEnabled', 'quietHoursEnd', 'quietHoursStart', 'randomSearchEnabled', 'refreshStatsOnPopupOpen', 'restockIntervalMin', 'restockWatcherEnabled',
    'rightSizeSearchBatch', 'runsPerDay', 'scheduledRunEnabled', 'scheduledRunTime', 'searchesPerBatch', 'sectionOrder', 'shortcutsEnabled', 'solidTiles', 'startupEnabled',
    'startupOncePerDay', 'startupOrder', 'streakBingAppMode', 'streakDailySetMode', 'streakEdgeMode', 'streakSearchMode', 'streakVisualMode', 'syncBingGoal',
    'tabCloseDelaySec', 'tabCloseMode', 'theme', 'tileBlur', 'topBarBackground']
  for (const key of keys) {
    assert.ok(key in DEFAULT_SETTINGS, `${key} exists in defaults`)
    assert.ok(source.includes(key), `${key} is still on the Settings tab`)
  }
})
