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

test('local API rejects explicit cross-site provenance and mismatched or malformed Origin', () => {
  assert.equal(ownerRequest(host, request({ origin: OWN }), owner), true)
  assert.equal(ownerRequest(host, request({ origin: OWN + '/', 'sec-fetch-site': 'same-origin' }), owner), true)
  assert.equal(ownerRequest(host, request({ 'sec-fetch-site': 'cross-site' }), owner), false)
  assert.equal(ownerRequest(host, request({ 'sec-fetch-site': 'same-site' }), owner), true)
  assert.equal(ownerRequest(host, request({ origin: OWN, 'sec-fetch-site': 'cross-site' }), owner), false)
  for (const origin of ['http://127.0.0.1:2950', 'https://evil.example', 'not a url', 'null']) {
    assert.equal(ownerRequest(host, request({ origin }), owner), false, origin)
  }
})

test('desktop requests without Origin or Fetch Metadata remain compatible', () => {
  // DSH Desktop uses its private application scheme and may not attach either header.
  // These are legitimate same-origin requests already authenticated as the host owner.
  assert.equal(ownerRequest(host, request(), owner), true)
  assert.equal(ownerRequest(host, request({ 'sec-fetch-site': 'none' }), owner), true)
  assert.equal(ownerRequest({ webServer: {} }, request(), owner), true)
  assert.equal(ownerRequest({}, request(), owner), true)
})