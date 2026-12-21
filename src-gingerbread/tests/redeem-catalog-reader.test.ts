import test from 'node:test'
import assert from 'node:assert/strict'
import { itemUrl } from '../src/background/readers/redeem-catalog.ts'

test('itemUrl opens only Rewards /redeem pages', () => {
  assert.equal(itemUrl('/redeem/sku/000899109000'), 'https://rewards.bing.com/redeem/sku/000899109000')
  assert.equal(itemUrl('https://rewards.bing.com/redeem/sa/shop'), 'https://rewards.bing.com/redeem/sa/shop')
  assert.equal(itemUrl('https://evil.example/redeem/sku/1'), null)
  assert.equal(itemUrl('/dashboard'), null)
  assert.equal(itemUrl('javascript:alert(1)'), null)
  assert.equal(itemUrl(''), null)
})
