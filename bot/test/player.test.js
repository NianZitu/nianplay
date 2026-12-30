const test = require('node:test')
const assert = require('node:assert')
const ytdlp = require('../src/sources/ytdlp')
const { GuildPlayer } = require('../src/player/GuildPlayer')

// yt-dlp stub: counts calls, resolves after a short delay (the real one takes seconds)
const calls = []
ytdlp.streamUrl = async (url) => { calls.push(url); await new Promise(r => setTimeout(r, 20)); return `https://audio.test/${url.slice(-11)}` }
ytdlp.streamInfo = async (url) => ({ url: await ytdlp.streamUrl(url), duration: 200 })

// Player without Discord: playback is stubbed, only the queue logic is exercised
function makePlayer() {
  const p = new GuildPlayer({ name: 'test', id: '1' }, { onEvent: () => {} })
  p.playIndex = async function (i) { this.index = i; this._fakeActive = true }
  // A started track counts as active (real playback is stubbed out)
  Object.defineProperty(p, 'isActive', { get() { return Boolean(this._fakeActive) } })
  return p
}
const item = (id, group = null, position = 0) => ({ id, title: id, url: `https://www.youtube.com/watch?v=${id.padEnd(11, 'x')}`, group: group ? { key: group, name: group, position } : null })
const ids = arr => arr.map(it => it.id)

test('enqueue starts the first item and "next" inserts after the current one', async () => {
  const p = makePlayer()
  await p.enqueue([item('a'), item('b'), item('c')])
  assert.strictEqual(p.current.id, 'a')
  await p.enqueue([item('n')], { next: true })
  assert.deepStrictEqual(ids(p.upcoming), ['n', 'b', 'c'])
})

test('adding while a track is active does not skip it; adding after the queue ended starts the new one', async () => {
  const p = makePlayer()
  await p.enqueue([item('a')])
  await p.enqueue([item('b')])
  assert.strictEqual(p.current.id, 'a', 'current track kept')
  p._fakeActive = false; p.index = p.queue.length   // queue ended
  await p.enqueue([item('c')])
  assert.strictEqual(p.current.id, 'c')
})

test('remove / move / skipTo use 1-based positions of the upcoming list', async () => {
  const p = makePlayer()
  await p.enqueue(['a', 'b', 'c', 'd', 'e'].map(x => item(x)))
  assert.strictEqual(p.remove(2).id, 'c')
  assert.deepStrictEqual(ids(p.upcoming), ['b', 'd', 'e'])
  assert.strictEqual(p.move(3, 1).id, 'e')
  assert.deepStrictEqual(ids(p.upcoming), ['e', 'b', 'd'])
  assert.strictEqual(p.remove(9), null)
  await p.skipTo(2)
  assert.strictEqual(p.current.id, 'b')
  assert.deepStrictEqual(ids(p.upcoming), ['d'])
  assert.strictEqual(p.clearUpcoming(), 1)
  assert.deepStrictEqual(ids(p.upcoming), [])
})

test('shuffle without groups keeps the current track and all items', async () => {
  const p = makePlayer()
  await p.enqueue(Array.from({ length: 20 }, (_, i) => item(`t${i}`)))
  const before = ids(p.upcoming).sort()
  const res = p.shuffle()
  assert.strictEqual(res.mode, 'normal')
  assert.strictEqual(p.current.id, 't0')
  assert.deepStrictEqual(ids(p.upcoming).sort(), before)
})

test('group shuffle: rest of the current group stays next, other groups stay whole', async () => {
  for (let run = 0; run < 50; run++) {
    const p = makePlayer()
    const queue = [
      item('a1', 'A', 0), item('a2', 'A', 1), item('a3', 'A', 2),
      item('b1', 'B', 0), item('b2', 'B', 1),
      item('c1', 'C', 0), item('c2', 'C', 1), item('c3', 'C', 2),
      item('x'), item('y'), item('z'),
    ]
    await p.enqueue(queue)            // playing a1
    const res = p.shuffle()
    assert.strictEqual(res.mode, 'groups')
    const up = ids(p.upcoming)
    assert.deepStrictEqual(up.slice(0, 2), ['a2', 'a3'], 'current group continues')
    assert.strictEqual(up.length, 10)
    for (const g of [['b1', 'b2'], ['c1', 'c2', 'c3']]) {
      const at = up.indexOf(g[0])
      assert.deepStrictEqual(up.slice(at, at + g.length), g, `group ${g[0][0]} intact and in order`)
    }
  }
})

const tick = (ms = 60) => new Promise(r => setTimeout(r, ms))

test('the next track is prepared in the background while the current one plays', async () => {
  const p = makePlayer()
  await p.enqueue([item('a'), item('b'), item('c')])
  p.prefetchNext()                       // what playIndex does once a track starts
  await tick()
  assert.ok(p.queue[1].streamUrl, 'next track already has its audio URL')
  assert.strictEqual(p.queue[2].streamUrl, undefined, 'only the next one, not the whole queue')
})

test('a lookup already running is shared (no second yt-dlp call for the same track)', async () => {
  const p = makePlayer()
  const it = item('shared')
  calls.length = 0
  await Promise.all([p._ensurePlayable(it), p._ensurePlayable(it), p._ensurePlayable(it)])
  assert.strictEqual(calls.length, 1)
  await p._ensurePlayable(it)            // ready now → no call
  assert.strictEqual(calls.length, 1)
})

test('prefetch follows /playnext, shuffle and loop modes', async () => {
  const p = makePlayer()
  await p.enqueue([item('a'), item('b')])
  await p.enqueue([item('n')], { next: true })
  await tick()
  assert.ok(p.queue[1].streamUrl, '/playnext item prepared')
  p.index = 2                            // last track playing
  assert.strictEqual(p._nextIndex(), -1)
  p.loop = 'queue'
  assert.strictEqual(p._nextIndex(), 0)
  p.loop = 'track'
  assert.strictEqual(p._nextIndex(), 2)
})

test('seekBy moves from the current position, clamps at 0 and skips past the end', async () => {
  const p = makePlayer()
  await p.enqueue([item('a'), item('b')])
  const cur = p.current
  Object.assign(cur, { streamUrl: 'https://audio.test/a', streamUrlAt: Date.now(), duration: 200 })
  let seekedTo = null
  p.seek = async (t) => { seekedTo = t; return t }
  Object.defineProperty(p, 'elapsed', { get: () => 100, configurable: true })
  assert.deepStrictEqual(await p.seekBy(30), { at: 130 })
  assert.deepStrictEqual(await p.seekBy(-150), { at: 0 })
  let skipped = false
  p.skip = async () => { skipped = true }
  assert.deepStrictEqual(await p.seekBy(120), { skipped: true })
  assert.ok(skipped)
  cur.streamUrl = null
  assert.strictEqual(await p.seekBy(10), false, 'still loading')
})

// ── End of a track: finished vs. audio cut by YouTube ──
function endPlayer() {
  const events = []
  const p = new GuildPlayer({ name: 'test', id: '1' }, { onEvent: (type, data) => events.push({ type, ...data }) })
  const played = []
  p.playIndex = async function (i, opts = {}) { this.index = i; played.push({ i, ...opts }) }
  p.player.stop = () => {}
  p.queue = [item('a'), item('b'), item('c'), item('d')]
  p.index = 0
  // A resource that played `secs` seconds of an audio `len` seconds long; ffmpeg exited with `code`
  p.fakeEnd = (secs, len, code) => {
    const res = { metadata: p.current, playbackDuration: secs * 1000, expectedEnd: len, exitCode: code }
    p.resource = res
    p.seekOffset = 0
    return p._onTrackEnd(res)
  }
  return { p, events, played }
}

test('a track that played to the end advances normally', async () => {
  const { p, played, events } = endPlayer()
  await p.fakeEnd(198, 200, 0)
  assert.deepStrictEqual(played, [{ i: 1 }])
  assert.strictEqual(events.length, 0)
})

test('audio cut in the middle resumes the same track from where it stopped, with a fresh URL', async () => {
  const { p, played } = endPlayer()
  p.current.streamUrl = 'https://dead.test'
  await p.fakeEnd(95.6, 200, 1)
  assert.deepStrictEqual(played, [{ i: 0, seek: 95, resume: true }])
  assert.strictEqual(p.current.streamUrl, null, 'dead URL dropped')
})

test('a track whose audio keeps dying is skipped after the retries, with a message', async () => {
  const { p, played, events } = endPlayer()
  await p.fakeEnd(1, 200, 1)          // retry 1
  await p.fakeEnd(1, 200, 1)          // retry 2
  await p.fakeEnd(1, 200, 1)          // gives up → next track
  assert.deepStrictEqual(played.map(x => x.i), [0, 0, 1])
  assert.ok(events.some(e => e.type === 'error' && /parou de tocar/.test(e.message)))
})

test('when every stream dies, playback stops after 3 tracks instead of skipping forever', async () => {
  const { p, played, events } = endPlayer()
  for (let n = 0; n < 9; n++) await p.fakeEnd(0.5, 200, 1)   // 3 tries per track × 3 tracks
  assert.ok(events.some(e => /3 faixas seguidas falharam/.test(e.message)), 'stopped with a message')
  assert.strictEqual(played.filter(x => !x.resume).length, 2, 'only moved on twice, then stopped')
  assert.strictEqual(p.resource, null)
})

test('a clean exit long before the end also counts as a cut (YouTube closed the connection)', async () => {
  const { p, played } = endPlayer()
  await p.fakeEnd(30, 200, 0)
  assert.deepStrictEqual(played, [{ i: 0, seek: 30, resume: true }])
})

test('a finished track resets the failure counter', async () => {
  const { p } = endPlayer()
  p.failures = 2
  await p.fakeEnd(200, 200, 0)
  assert.strictEqual(p.failures, 0)
})

// ── YouTube URLs that only work a few seconds after they are given out ──
function loadPlayer() {
  const p = new GuildPlayer({ name: 'test', id: '1' }, { onEvent: () => {} })
  const started = []
  p._startStream = async (it) => { started.push({ id: it.id, at: Date.now() }); p.resource = {} }
  p.player.stop = () => {}
  Object.defineProperty(p.player, 'state', { get: () => ({ status: 'playing' }) })
  return { p, started }
}

test('availableAtOf: seconds from yt-dlp to ms, 0 when the URL already works', () => {
  assert.strictEqual(ytdlp.availableAtOf({ available_at: 1000 }), 1000500)
  assert.strictEqual(ytdlp.availableAtOf({}), 0)
  assert.strictEqual(ytdlp.availableAtOf(null), 0)
})

test('the audio is only opened after the time YouTube set (URL that came with /play, and fresh URL)', async () => {
  const { p, started } = loadPlayer()
  const at = Date.now() + 150
  p.queue = [{ ...item('a'), streamUrl: 'https://audio.test/a', streamUrlAt: Date.now(), streamAvailableAt: at }]
  await p.playIndex(0)
  assert.ok(started[0].at >= at - 5, 'waited for the URL of /play')

  const old = ytdlp.streamInfo
  let at2
  ytdlp.streamInfo = async () => { at2 = Date.now() + 150; return { url: 'https://audio.test/b', duration: 200, availableAt: at2 } }
  try {
    p.queue.push(item('b'))
    await p.playIndex(1)
  } finally { ytdlp.streamInfo = old }
  assert.ok(started[1].at >= at2 - 5, 'waited for the fresh URL')
})

test('stop or skip while a track is still waiting: the old one never starts', async () => {
  const { p, started } = loadPlayer()
  const waiting = id => ({ ...item(id), streamUrl: 'https://audio.test/x', streamUrlAt: Date.now(), streamAvailableAt: Date.now() + 100 })
  p.queue = [waiting('a')]
  const load = p.playIndex(0)
  p.stop()
  await load
  await tick(150)
  assert.deepStrictEqual(started, [])

  p.queue = [waiting('a'), waiting('b')]
  const first = p.playIndex(0)
  const second = p.playIndex(1)
  await Promise.all([first, second])
  assert.deepStrictEqual(started.map(s => s.id), ['b'])
  assert.strictEqual(p.loading, false)
  clearTimeout(p.idleTimer)
})
