import test from 'node:test'
import assert from 'node:assert/strict'
import { ownerRequest } from '../index.js'

const OWN = 'http://127.0.0.1:2949'
const owner = { principal: { kind: 'owner' } }
const host = { webServer: { getOrigin: () => OWN } }
const request = (headers = {}) => ({ headers })

test('local API rejects any principal other than the host owner', () => {
  for (const peer of [undefined, null, {}, { principal: {} }, { principal: { kind: 'guest' } }, { principal: { kind: 'remote' } }]) {
    assert.equal(ownerRequest(host, request(), peer), false)
  }
  assert.equal(ownerRequest(host, request(), owner), true)
})

test('local API honours same-origin provenance and rejects same-site or cross-site requests', () => {
  assert.equal(ownerRequest(host, request({ origin: OWN }), owner), true)
  assert.equal(ownerRequest(host, request({ origin: OWN + '/', 'sec-fetch-site': 'same-origin' }), owner), true)
  assert.equal(ownerRequest(host, request({ 'sec-fetch-site': 'none' }), owner), true)
  for (const site of ['same-site', 'cross-site', 'CROSS-SITE', ' other ']) {
    assert.equal(ownerRequest(host, request({ 'sec-fetch-site': site }), owner), false, site)
  }
  for (const origin of ['http://127.0.0.1:2950', 'https://evil.example', 'not a url', 'null']) {
    assert.equal(ownerRequest(host, request({ origin }), owner), false, origin)
  }
  assert.equal(ownerRequest({ webServer: {} }, request({ origin: OWN }), owner), false)
})

test('destructive POST requires a known-host same-origin Origin without breaking origin-less hosts', () => {
  const options = { requireOrigin: true }
  assert.equal(ownerRequest(host, request(), owner, options), false)
  assert.equal(ownerRequest(host, request({ 'sec-fetch-site': 'same-origin' }), owner, options), false)
  assert.equal(ownerRequest(host, request({ origin: OWN }), owner, options), true)
  assert.equal(ownerRequest({ webServer: {} }, request(), owner, options), true)
  assert.equal(ownerRequest({}, request(), owner, options), true)
})