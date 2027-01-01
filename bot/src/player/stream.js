// Audio stream for one track: ffmpeg reads the direct YouTube audio URL and outputs raw PCM for
// Discord (48 kHz stereo). Nothing is written to disk. NianPlay's per-track LUFS gain and cut
// segments are applied here with ffmpeg filters, so playlists sound like in the app.
const { spawn } = require('child_process')
const config = require('../config')

// Cut segments (seconds of the original audio), sorted and merged — same rules as the app's player
function normalizeCuts(cuts, duration = 0) {
  const list = (Array.isArray(cuts) ? cuts : [])
    .map(c => ({ start: Math.max(0, Number(c.start) || 0), end: Math.max(0, Number(c.end) || 0) }))
    .map(c => duration ? { start: Math.min(c.start, duration), end: Math.min(c.end, duration) } : c)
    .filter(c => c.end > c.start)
    .sort((a, b) => a.start - b.start)
  const merged = []
  for (const c of list) {
    const prev = merged[merged.length - 1]
    if (prev && c.start <= prev.end) prev.end = Math.max(prev.end, c.end)
    else merged.push({ ...c })
  }
  return merged
}

const playableDuration = (duration, cuts) =>
  Math.max(0, (duration || 0) - cuts.reduce((s, c) => s + (c.end - c.start), 0))

// Position in the "playable" timeline (cuts removed) → position in the original audio
function playableToAudio(t, cuts) {
  let cursor = 0, remaining = Math.max(0, t)
  for (const c of cuts) {
    const before = Math.max(0, c.start - cursor)
    // "<" and not "<=": exactly where a cut begins → jump to its end (e.g. t=0 with a cut intro)
    if (remaining < before) return cursor + remaining
    remaining -= before
    cursor = c.end
  }
  return cursor + remaining
}

// Parts of the original audio that are played, from `audioStart` on: [{ start, end }] (end null =
// until the audio ends). ffmpeg opens each part directly instead of reading and discarding the cuts:
// YouTube sends the audio slowly, so a cut of a minute took longer than the time limit to go by and
// the track "didn't start".
const MIN_PART = 0.5      // leftovers shorter than this (cut that ends right at the end) are dropped
function playedParts({ cuts = [], audioStart = 0, duration = 0 }) {
  const parts = []
  let cursor = audioStart
  for (const c of cuts) {
    if (c.end <= cursor) continue
    if (c.start - cursor >= MIN_PART) parts.push({ start: cursor, end: c.start })
    cursor = Math.max(cursor, c.end)
  }
  if (!parts.length || !duration || duration - cursor >= MIN_PART) parts.push({ start: cursor, end: null })
  return parts
}

// Browser identity used when yt-dlp didn't give one: YouTube answers 403 to some default
// User-Agents (curl's for sure; ffmpeg's "Lavf" is not guaranteed to pass either).
const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

// ffmpeg arguments that send the same HTTP headers yt-dlp used to get the URL
function headerArgs(headers = {}) {
  const ua = headers['User-Agent'] || DEFAULT_UA
  const rest = Object.entries(headers)
    .filter(([k, v]) => k.toLowerCase() !== 'user-agent' && v && !/[\r\n]/.test(`${k}${v}`))
    .map(([k, v]) => `${k}: ${v}\r\n`).join('')
  return ['-user_agent', ua, ...(rest ? ['-headers', rest] : [])]
}

// ffmpeg arguments: one input per played part, joined in order, with the gain applied
function ffmpegArgs(audioUrl, { audioStart = 0, gain = 0, cuts = [], duration = 0, headers = {} } = {}) {
  const parts = playedParts({ cuts, audioStart, duration })
  const inputs = parts.flatMap(p => [
    ...headerArgs(headers),
    '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_on_network_error', '1', '-reconnect_delay_max', '5',
    ...(p.start > 0 ? ['-ss', p.start.toFixed(3)] : []),
    ...(p.end !== null ? ['-t', (p.end - p.start).toFixed(3)] : []),
    '-i', audioUrl,
  ])
  const volume = gain ? `volume=${Number(gain).toFixed(2)}dB` : ''
  const join = parts.length > 1
    ? `${parts.map((_, i) => `[${i}:a:0]`).join('')}concat=n=${parts.length}:v=0:a=1${volume ? `,${volume}` : ''}[out]`
    : ''
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    ...inputs,
    ...(join ? ['-filter_complex', join, '-map', '[out]'] : ['-vn', ...(volume ? ['-af', volume] : [])]),
    '-f', 's16le', '-ar', '48000', '-ac', '2', 'pipe:1',
  ]
}

// Spawns ffmpeg; returns { process, stream } where stream is raw s16le PCM
function createPcmStream(audioUrl, options) {
  const proc = spawn(config.ffmpegPath, ffmpegArgs(audioUrl, options), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  // Without a listener, a missing ffmpeg ('spawn ENOENT') would crash the whole bot
  proc.on('error', err => {
    proc.spawnError = err
    proc.stdout.destroy(new Error(`Não foi possível executar o ffmpeg (${err.code || err.message})`))
  })
  let stderr = ''
  proc.stderr.setEncoding('utf8')
  proc.stderr.on('data', d => { stderr = (stderr + d).slice(-2000) })
  proc.lastError = () => stderr.trim()
  return { process: proc, stream: proc.stdout }
}

module.exports = { normalizeCuts, playableDuration, playableToAudio, playedParts, ffmpegArgs, headerArgs, createPcmStream }
