// JavaScript runtime for yt-dlp.
//
// For some videos YouTube only accepts a download link after a small JavaScript challenge is solved.
// yt-dlp needs an external runtime for that; without one it gets a link that answers "HTTP Error 403".
// Electron's own Node is too old for yt-dlp, so we use the Node installed on the computer when yt-dlp
// accepts it, otherwise we download Deno (yt-dlp's default runtime) from its official releases.
const path   = require('path')
const fs     = require('fs')
const zlib   = require('zlib')
const crypto = require('crypto')
const { promisify } = require('util')
const { spawn } = require('child_process')

const inflateRaw = promisify(zlib.inflateRaw)

const TARGETS = {
  'win32-x64':   'x86_64-pc-windows-msvc',
  'win32-arm64': 'aarch64-pc-windows-msvc',
  'linux-x64':   'x86_64-unknown-linux-gnu',
  'linux-arm64': 'aarch64-unknown-linux-gnu',
}

function denoPath() {
  const { app } = require('electron')
  return path.join(app.getPath('userData'), process.platform === 'win32' ? 'deno.exe' : 'deno')
}

function runtimeArgs() {
  const args = ['--js-runtimes', 'node']
  const deno = denoPath()
  if (fs.existsSync(deno)) args.push('--js-runtimes', `deno:${deno}`)
  return args
}

// "[debug] JS runtimes: deno-2.9.10, node-20.19.1 (unsupported)" → is any of them usable?
function hasUsableRuntime(line) {
  return line.split(',').some(r => /-\d/.test(r) && !/unsupported/i.test(r))
}

// Asks yt-dlp itself which runtimes it accepts, so the minimum versions are never hard-coded here.
// usable: true/false, or null when this yt-dlp does not know the option / did not answer.
function probe() {
  return new Promise((resolve) => {
    let out = ''
    const proc = spawn(require('./ytdlp-path'), ['-v', ...runtimeArgs()], { windowsHide: true })
    const timer = setTimeout(() => proc.kill(), 30000)
    proc.stdout.on('data', d => { out += d })
    proc.stderr.on('data', d => { out += d })
    proc.on('error', () => { clearTimeout(timer); resolve({ usable: null }) })
    proc.on('close', () => {
      clearTimeout(timer)
      const line = out.match(/JS runtimes: (.*)/)?.[1]
      resolve({
        usable: line === undefined ? null : hasUsableRuntime(line),
        unknownOption: /no such option/i.test(out),
        line,
      })
    })
  })
}

async function get(url, ms) {
  const res = await require('electron').net.fetch(url, { signal: AbortSignal.timeout(ms) })
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`)
  return Buffer.from(await res.arrayBuffer())
}

// Reads one file out of a zip (Deno's has a single one), without extra dependencies
async function unzipEntry(zip, name) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (end < 0) throw new Error('zip inválido')
  let pos = zip.readUInt32LE(end + 16)
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    const method   = zip.readUInt16LE(pos + 10)
    const packed   = zip.readUInt32LE(pos + 20)
    const size     = zip.readUInt32LE(pos + 24)
    const nameLen  = zip.readUInt16LE(pos + 28)
    const local    = zip.readUInt32LE(pos + 42)
    if (zip.toString('utf8', pos + 46, pos + 46 + nameLen) === name) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
      const raw   = zip.subarray(start, start + packed)
      const data  = method === 0 ? raw : await inflateRaw(raw)
      if (data.length !== size) throw new Error('zip incompleto')
      return data
    }
    pos += 46 + nameLen + zip.readUInt16LE(pos + 30) + zip.readUInt16LE(pos + 32)
  }
  throw new Error(`${name} não está no zip`)
}

async function downloadDeno() {
  const target = TARGETS[`${process.platform}-${process.arch}`]
  if (!target) throw new Error(`sem Deno para ${process.platform}-${process.arch}`)

  const version = (await get('https://dl.deno.land/release-latest.txt', 20000)).toString().trim()
  if (!/^v\d+\.\d+\.\d+$/.test(version)) throw new Error('versão do Deno inesperada')

  const url = `https://github.com/denoland/deno/releases/download/${version}/deno-${target}.zip`
  const [zip, sums] = await Promise.all([get(url, 300000), get(`${url}.sha256sum`, 30000)])
  const expected = sums.toString().match(/\b[0-9a-f]{64}\b/i)?.[0].toLowerCase()
  const actual   = crypto.createHash('sha256').update(zip).digest('hex')
  if (!expected || expected !== actual) throw new Error('o arquivo do Deno não confere com o oficial')

  // Written under another name first: a half-written file must never look like a ready one
  const dest = denoPath()
  const tmp  = `${dest}.tmp`
  await fs.promises.writeFile(tmp, await unzipEntry(zip, path.basename(dest)), { mode: 0o755 })
  await fs.promises.rename(tmp, dest)
  console.log('[JS runtime] Deno', version, 'ready at', dest)
}

async function prepare() {
  let state = await probe()
  if (state.unknownOption) return { args: [], ready: false }   // yt-dlp from before --js-runtimes
  if (state.usable === false) {
    console.log('[JS runtime] None usable, downloading Deno...')
    try {
      await downloadDeno()
      state = await probe()
    } catch (err) {
      console.error('[JS runtime] Deno download failed:', err.message)
    }
  }
  console.log('[JS runtime]', state.line ?? 'unknown')
  return { args: runtimeArgs(), ready: state.usable === true }
}

let current = null

// { args, ready }: args for yt-dlp. Never rejects. When it could not get ready, the next call tries again.
function ensureJsRuntime() {
  if (!current) {
    current = prepare()
      .catch(err => {
        console.error('[JS runtime]', err.message)
        return { args: [], ready: false }
      })
      .then(result => {
        if (!result.ready) current = null
        return result
      })
  }
  return current
}

module.exports = { ensureJsRuntime, hasUsableRuntime, unzipEntry }
