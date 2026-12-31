// Cut segments (seconds of the ORIGINAL audio) shared by the player and the cut editor.
// "Playable" time is the time shown by the player, with the cuts removed.

const END_SNAP = 1   // a cut ending less than 1 s before the end goes to the end (no leftover tail)

export function normalizedCuts(track, duration = 0) {
  const max = Number(duration) || Number(track?.duration) || 0
  const cuts = (Array.isArray(track?.cut_segments) ? track.cut_segments : [])
    .map(seg => ({
      start: Math.max(0, Number(seg.start) || 0),
      end: Math.max(0, Number(seg.end) || 0),
    }))
    .map(seg => max ? { start: Math.min(seg.start, max), end: max - seg.end < END_SNAP ? max : seg.end } : seg)
    .filter(seg => seg.end > seg.start)
    .sort((a, b) => a.start - b.start)

  const merged = []
  for (const cut of cuts) {
    const prev = merged[merged.length - 1]
    if (prev && cut.start <= prev.end) prev.end = Math.max(prev.end, cut.end)
    else merged.push({ ...cut })
  }
  return merged
}

export function playableDuration(track, audioDuration = 0) {
  const dur = Number(audioDuration) || Number(track?.duration) || 0
  if (!dur) return 0
  const removed = normalizedCuts(track, dur).reduce((sum, cut) => sum + (cut.end - cut.start), 0)
  return Math.max(0, dur - removed)
}

export function audioToPlayableTime(audioTime, track, audioDuration = 0) {
  const time = Math.max(0, Number(audioTime) || 0)
  let removedBefore = 0
  for (const cut of normalizedCuts(track, audioDuration)) {
    if (time >= cut.end) {
      removedBefore += cut.end - cut.start
    } else if (time > cut.start) {
      return Math.max(0, cut.start - removedBefore)
    } else {
      break
    }
  }
  return Math.max(0, time - removedBefore)
}

export function playableToAudioTime(playableTime, track, audioDuration = 0) {
  const target = Math.max(0, Number(playableTime) || 0)
  let cursor = 0
  let remaining = target
  for (const cut of normalizedCuts(track, audioDuration)) {
    const availableBeforeCut = Math.max(0, cut.start - cursor)
    if (remaining <= availableBeforeCut) return cursor + remaining
    remaining -= availableBeforeCut
    cursor = cut.end
  }
  const dur = Number(audioDuration) || Number(track?.duration) || 0
  const audioTime = cursor + remaining
  return dur ? Math.min(audioTime, dur) : audioTime
}

// ── Editor ──
const round = s => Math.round(s * 100) / 100

// Cuts as they are stored: inside the track, sorted, overlapping ones joined
export function cleanCuts(cuts, duration = 0) {
  const max = Number(duration) || 0
  const list = (Array.isArray(cuts) ? cuts : [])
    .map(cut => ({
      start: round(Math.max(0, Number(cut.start) || 0)),
      end: round(Math.max(0, max ? Math.min(Number(cut.end) || 0, max) : Number(cut.end) || 0)),
      label: String(cut.label || '').trim(),
    }))
    .filter(cut => cut.end > cut.start)
    .sort((a, b) => a.start - b.start)
  const merged = []
  for (const cut of list) {
    const prev = merged[merged.length - 1]
    if (prev && cut.start < prev.end) prev.end = Math.max(prev.end, cut.end)
    else merged.push(cut)
  }
  return merged
}

// 83.46 → "1:23.4"
export function formatPrecise(seconds) {
  const tenths = Math.max(0, Math.round((Number(seconds) || 0) * 10))
  const sec = Math.floor(tenths / 10)
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}.${tenths % 10}`
}

// "1:23.4", "1:23,4", "83.4", "1:02:03" → seconds, or null
export function parseTime(value) {
  const text = String(value || '').trim().replace(',', '.')
  if (!text) return null
  const parts = text.split(':').map(part => part.trim() === '' ? NaN : Number(part))
  if (parts.length > 3 || parts.some(part => !Number.isFinite(part) || part < 0)) return null
  return parts.reduce((total, part) => total * 60 + part, 0)
}
