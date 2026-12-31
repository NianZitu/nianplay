// Audio helpers for cuts: exact seeking and the waveform of the cut editor.
//
// Downloads are VBR MP3. Chromium seeks in them by estimating the byte position from a 100-entry
// table, so the audio can land SECONDS away from the time the player reports, and cuts skip the
// wrong part. The same MP3 stream inside an MP4 container has an exact index: we copy it there
// (no re-encoding, the original file is never touched) and play the copy for tracks with cuts.

const path   = require('path')
const fs     = require('fs')
const crypto = require('crypto')
const { spawn } = require('child_process')

const CACHE_LIMIT = 1024 * 1024 * 1024   // 1 GB: the least recently used copies are dropped
const PEAKS_PER_SECOND = 20
const PEAK_RATE = 8000                   // Hz used to measure the peaks

const cacheDir = () => path.join(require('electron').app.getPath('userData'), 'precise-audio')

function ffmpegPath() {
  const { app } = require('electron')
  const p = require('ffmpeg-static')
  return app.isPackaged ? p.replace('app.asar', 'app.asar.unpacked') : p
}

// Cache file for a source file; a replaced/edited source gets another name
async function cacheFile(filePath, ext) {
  const st = await fs.promises.stat(filePath)
  const key = crypto.createHash('sha1').update(`${path.resolve(filePath)}|${st.size}|${st.mtimeMs}`).digest('hex')
  return path.join(cacheDir(), key + ext)
}

async function isUsable(file) {
  try {
    if (!(await fs.promises.stat(file)).size) return false
    const now = new Date()
    await fs.promises.utimes(file, now, now)   // mark as recently used
    return true
  } catch { return false }
}

function runFfmpeg(args, onData) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath(), ['-v', 'error', '-nostdin', ...args], { windowsHide: true })
    let err = ''
    proc.stdout.on('data', chunk => onData?.(chunk))
    proc.stderr.on('data', chunk => { err = (err + chunk).slice(-500) })
    proc.on('error', reject)
    proc.on('close', code => code === 0 ? resolve() : reject(new Error(err.trim() || `ffmpeg ${code}`)))
  })
}

async function pruneCache(keep) {
  const dir = cacheDir()
  const files = []
  for (const name of await fs.promises.readdir(dir)) {
    const file = path.join(dir, name)
    try { const st = await fs.promises.stat(file); files.push({ file, size: st.size, used: st.mtimeMs }) } catch {}
  }
  let total = files.reduce((s, f) => s + f.size, 0)
  for (const f of files.sort((a, b) => a.used - b.used)) {
    if (total <= CACHE_LIMIT) break
    if (f.file === keep) continue
    try { await fs.promises.unlink(f.file); total -= f.size } catch {}   // in use: next time
  }
}

// Same request twice at the same time → one job
const running = new Map()
function once(key, job) {
  if (!running.has(key)) running.set(key, job().finally(() => running.delete(key)))
  return running.get(key)
}

// Path to play so that seeks are exact. Formats that already seek well are returned as they are.
async function precisePath(filePath) {
  if (!/\.mp3$/i.test(filePath || '')) return filePath
  const out = await cacheFile(filePath, '.m4a')
  return once(out, async () => {
    if (await isUsable(out)) return out
    await fs.promises.mkdir(cacheDir(), { recursive: true })
    const tmp = `${out}.${process.pid}.tmp`
    try {
      await runFfmpeg(['-y', '-i', filePath, '-map', '0:a:0', '-map_metadata', '-1', '-c', 'copy', '-f', 'mp4', '-movflags', '+faststart', tmp])
      await fs.promises.rename(tmp, out)
    } finally {
      await fs.promises.rm(tmp, { force: true }).catch(() => {})
    }
    await pruneCache(out).catch(() => {})
    return out
  })
}

// Loudest sample of each 1/20 s, 0-255 → { perSecond, data: Uint8Array }
async function waveform(filePath) {
  const out = await cacheFile(filePath, '.peaks')
  return once(out, async () => {
    if (await isUsable(out)) return { perSecond: PEAKS_PER_SECOND, data: new Uint8Array(await fs.promises.readFile(out)) }
    const perPeak = PEAK_RATE / PEAKS_PER_SECOND
    const peaks = []
    let max = 0, count = 0, carry = null
    await runFfmpeg(['-i', filePath, '-map', '0:a:0', '-ac', '1', '-ar', String(PEAK_RATE), '-f', 's16le', '-'], chunk => {
      const buf = carry ? Buffer.concat([carry, chunk]) : chunk
      const end = buf.length - (buf.length % 2)
      for (let i = 0; i < end; i += 2) {
        const v = Math.abs(buf.readInt16LE(i))
        if (v > max) max = v
        if (++count === perPeak) { peaks.push(Math.min(255, max >> 7)); max = 0; count = 0 }
      }
      carry = end < buf.length ? buf.subarray(end) : null
    })
    if (count) peaks.push(Math.min(255, max >> 7))
    const data = Uint8Array.from(peaks)
    await fs.promises.mkdir(cacheDir(), { recursive: true })
    await fs.promises.writeFile(out, data).catch(() => {})
    return { perSecond: PEAKS_PER_SECOND, data }
  })
}

function registerPreciseAudio(ipcMain) {
  // On any failure the player just uses the original file
  ipcMain.handle('audio:precise', async (_, filePath) => {
    try { return await precisePath(filePath) }
    catch (err) { console.error('[Audio] precise copy failed:', err.message); return null }
  })
  ipcMain.handle('audio:waveform', async (_, filePath) => {
    try { return await waveform(filePath) }
    catch (err) { console.error('[Audio] waveform failed:', err.message); return null }
  })
}

module.exports = { registerPreciseAudio, precisePath, waveform }
