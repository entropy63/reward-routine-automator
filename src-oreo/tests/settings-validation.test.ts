import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts'
import { normalizeSettings, validateSettings } from '../src/shared/settings-validation.ts'

test('stored settings keep valid user preferences while invalid fields fall back individually', () => {
  const input = { theme: 'nord', startupEnabled: false, hiddenSections: null, minDelaySec: NaN, background: {}, searchesPerBatch: -1, quietHoursStart: 'not a time' }
  const normalized = normalizeSettings(input, DEFAULT_SETTINGS)
  assert.equal(normalized.theme, 'nord')
  assert.equal(normalized.startupEnabled, false)
  assert.deepEqual(normalized.hiddenSections, DEFAULT_SETTINGS.hiddenSections)
  assert.equal(normalized.searchesPerBatch, DEFAULT_SETTINGS.searchesPerBatch)
  assert.deepEqual(input.hiddenSections, null)
  assert.deepEqual(normalizeSettings(null, DEFAULT_SETTINGS), DEFAULT_SETTINGS)
})

test('strict validation rejects invalid patches, unknown steps and reversed pacing', () => {
  for (const invalid of [{ startupEnabled: 'yes' }, { startupOrder: ['bogus'] }, { popupHeight: 10 }, { minDelaySec: 20, maxDelaySec: 10 }]) assert.throws(() => validateSettings(invalid, DEFAULT_SETTINGS))
  assert.deepEqual(validateSettings({ theme: 'nord', unknownFuture: true }, DEFAULT_SETTINGS), { theme: 'nord' })
  assert.deepEqual(validateSettings({ quietHoursStart: '23:59', quietHoursEnd: '07:00' }, DEFAULT_SETTINGS), { quietHoursStart: '23:59', quietHoursEnd: '07:00' })
  const normalized = normalizeSettings({ minDelaySec: 30, maxDelaySec: 10 }, DEFAULT_SETTINGS)
  assert.ok(normalized.maxDelaySec >= normalized.minDelaySec)
})

// Oreo 8.0 flips the default: bars get a solid backing (DEFAULT_SETTINGS = true),
// so a legacy settings object that lacks the keys now lands on the defaults.
test('navigation backgrounds default to the Oreo defaults for legacy settings and retain independent saved choices', () => {
  const legacy = normalizeSettings({ theme: 'nord', tileBlur: 8 }, DEFAULT_SETTINGS)
  assert.equal(legacy.topBarBackground, DEFAULT_SETTINGS.topBarBackground)
  assert.equal(legacy.bottomBarBackground, DEFAULT_SETTINGS.bottomBarBackground)
  assert.equal(legacy.tileBlur, 8)
  for (const topBarBackground of [false, true]) {
    for (const bottomBarBackground of [false, true]) {
      const choices = { topBarBackground, bottomBarBackground }
      assert.deepEqual(validateSettings(choices, DEFAULT_SETTINGS), choices)
      const normalized = normalizeSettings(choices, DEFAULT_SETTINGS)
      assert.equal(normalized.topBarBackground, topBarBackground)
      assert.equal(normalized.bottomBarBackground, bottomBarBackground)
    }
  }
})

test('navigation backgrounds require booleans for writes and recover malformed saved fields individually', () => {
  for (const key of ['topBarBackground', 'bottomBarBackground'] as const) {
    for (const value of ['false', 'true', 0, 1, null, [], {}]) {
      assert.throws(() => validateSettings({ [key]: value }, DEFAULT_SETTINGS), new RegExp(`Invalid setting: ${key}`))
      const other = key === 'topBarBackground' ? 'bottomBarBackground' : 'topBarBackground'
      const normalized = normalizeSettings({ [key]: value, [other]: true }, DEFAULT_SETTINGS)
      assert.equal(normalized[key], DEFAULT_SETTINGS[key])
      assert.equal(normalized[other], true)
    }
  }
})

test('estimate settings: defaults, enums, ranges and long goal text', () => {
  assert.equal(DEFAULT_SETTINGS.goalMode, 'number')
  assert.equal(DEFAULT_SETTINGS.runsPerDay, 1)
  assert.equal(DEFAULT_SETTINGS.bonusLevelUpPts, 420)
  assert.equal(DEFAULT_SETTINGS.bonusDefaultSearchPts, 210)
  assert.equal(DEFAULT_SETTINGS.defaultSearchBing, false)
  for (const key of ['streakSearchMode', 'streakDailySetMode', 'streakEdgeMode', 'streakBingAppMode', 'streakVisualMode'] as const) {
    assert.equal(DEFAULT_SETTINGS[key], 'auto')
    assert.deepEqual(validateSettings({ [key]: 'off' }, DEFAULT_SETTINGS), { [key]: 'off' })
    assert.throws(() => validateSettings({ [key]: 'sometimes' }, DEFAULT_SETTINGS), new RegExp(`Invalid setting: ${key}`))
  }
  assert.throws(() => validateSettings({ goalMode: 'both' }, DEFAULT_SETTINGS))
  assert.throws(() => validateSettings({ runsPerDay: 0 }, DEFAULT_SETTINGS))
  assert.throws(() => validateSettings({ bonusLevelUpPts: -1 }, DEFAULT_SETTINGS))
  const long = 'x'.repeat(250)
  assert.deepEqual(validateSettings({ goalRedeemLabel: long, goalRedeemHref: 'https://rewards.bing.com/' + 'a'.repeat(300) }, DEFAULT_SETTINGS).goalRedeemLabel, long)
  assert.throws(() => validateSettings({ goalRedeemLabel: 'x'.repeat(301) }, DEFAULT_SETTINGS))
  // a corrupt saved field falls back alone
  const n = normalizeSettings({ goalMode: 'bogus', runsPerDay: 3 }, DEFAULT_SETTINGS)
  assert.equal(n.goalMode, 'number'); assert.equal(n.runsPerDay, 3)
})

test('redeem goal settings default to an extension-only number goal and validate strictly', () => {
  assert.equal(DEFAULT_SETTINGS.goalMode, 'number')
  assert.equal(DEFAULT_SETTINGS.syncBingGoal, false)
  assert.equal(DEFAULT_SETTINGS.goalRedeemTitle, '')
  assert.equal(DEFAULT_SETTINGS.goalRedeemPts, 0)
  const goal = { goalMode: 'redeem', goalRedeemTitle: 'Amazon.sa 50 SAR Gift Card', goalRedeemLabel: '50 SAR', goalRedeemPts: 18660, goalRedeemHref: '/redeem/sku/000899109000', syncBingGoal: true }
  assert.deepEqual(validateSettings(goal, DEFAULT_SETTINGS), goal)
  for (const bad of [{ goalMode: 'bing' }, { goalRedeemPts: -1 }, { syncBingGoal: 'on' }]) assert.throws(() => validateSettings(bad, DEFAULT_SETTINGS))
  assert.equal(normalizeSettings({ goalMode: 'bing' }, DEFAULT_SETTINGS).goalMode, 'number')
})
