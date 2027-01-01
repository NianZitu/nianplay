const test = require('node:test')
const assert = require('node:assert')
const { headerArgs, playableToAudio, playedParts, ffmpegArgs } = require('../src/player/stream')

test('ffmpeg gets the HTTP headers yt-dlp used (and a browser User-Agent by default)', () => {
  const args = headerArgs({ 'User-Agent': 'Mozilla/5.0 Test', 'Accept-Language': 'en-us', 'Sec-Fetch-Mode': 'navigate' })
  assert.deepStrictEqual(args.slice(0, 2), ['-user_agent', 'Mozilla/5.0 Test'])
  assert.strictEqual(args[2], '-headers')
  assert.strictEqual(args[3], 'Accept-Language: en-us\r\nSec-Fetch-Mode: navigate\r\n')
  const def = headerArgs({})
  assert.strictEqual(def[0], '-user_agent')
  assert.match(def[1], /^Mozilla\/5\.0/)
  assert.strictEqual(def.length, 2)
  assert.ok(!headerArgs({ 'X-Bad': 'a\r\nInjected: 1' }).includes('-headers'), 'no header injection')
})

test('a cut at the beginning is skipped, not read (the track used to time out before starting)', () => {
  const cuts = [{ start: 0, end: 65.25 }]
  assert.strictEqual(playableToAudio(0, cuts), 65.25)
  assert.strictEqual(playableToAudio(10, cuts), 75.25)
  const args = ffmpegArgs('https://audio.test/a', { cuts, audioStart: playableToAudio(0, cuts), duration: 890, gain: -0.5 })
  assert.ok(args.indexOf('-ss') < args.indexOf('-i'), 'seeks in the input')
  assert.strictEqual(args[args.indexOf('-ss') + 1], '65.250')
  assert.strictEqual(args[args.indexOf('-af') + 1], 'volume=-0.50dB')
})

test('cuts in the middle and at the end: only the played parts are opened', () => {
  const cuts = [{ start: 0, end: 10 }, { start: 50, end: 90 }, { start: 180, end: 199.98 }]
  assert.deepStrictEqual(playedParts({ cuts, audioStart: 10, duration: 200 }), [{ start: 10, end: 50 }, { start: 90, end: 180 }])
  assert.deepStrictEqual(playedParts({ cuts, audioStart: 100, duration: 200 }), [{ start: 100, end: 180 }], 'seek after the cut')
  assert.deepStrictEqual(playedParts({}), [{ start: 0, end: null }])
  const args = ffmpegArgs('https://audio.test/a', { cuts, audioStart: 10, duration: 200, gain: 2 })
  assert.strictEqual(args.filter(a => a === '-i').length, 2)
  assert.strictEqual(args[args.indexOf('-filter_complex') + 1], '[0:a:0][1:a:0]concat=n=2:v=0:a=1,volume=2.00dB[out]')
  assert.strictEqual(playableToAudio(40, cuts), 90, 'seek to where a cut begins lands after it')
})
