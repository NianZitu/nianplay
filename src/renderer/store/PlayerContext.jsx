import React, { createContext, useContext, useRef, useState, useCallback, useMemo } from 'react'
import { mediaUrl } from '../utils/covers'

const PlayerContext = createContext(null)
// Progress/duration change ~4x per second while playing. They live in their own
// context so only the progress bars re-render, not every page using usePlayer().
const PlayerProgressContext = createContext(null)

function fisherYates(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Shuffled play order for a queue with "grupos de sequência": every group stays together and in
// its own order; only the order of the groups and loose tracks is random. The current track's
// group comes first, whole: what comes before the current track in it counts as already played.
function groupedShuffleOrder(queue, startIdx) {
  const units = new Map()
  queue.forEach((t, i) => {
    const key = t?.group_id ? `g:${t.group_id}` : i
    if (!units.has(key)) units.set(key, [])
    units.get(key).push(i)
  })
  for (const unit of units.values()) {
    unit.sort((a, b) => (queue[a]?.group_position ?? 0) - (queue[b]?.group_position ?? 0) || a - b)
  }
  const all = [...units.values()]
  const first = all.find(unit => unit.includes(startIdx)) || []
  return [...first, ...fisherYates(all.filter(unit => unit !== first)).flat()]
}

const END_SNAP = 1   // a cut ending less than 1 s before the end goes to the end (no leftover tail)

function normalizedCuts(track, duration = 0) {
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

function playableDuration(track, audioDuration = 0) {
  const dur = Number(audioDuration) || Number(track?.duration) || 0
  if (!dur) return 0
  const removed = normalizedCuts(track, dur).reduce((sum, cut) => sum + (cut.end - cut.start), 0)
  return Math.max(0, dur - removed)
}

function audioToPlayableTime(audioTime, track, audioDuration = 0) {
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

function playableToAudioTime(playableTime, track, audioDuration = 0) {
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

export function PlayerProvider({ children }) {
  const audioRef    = useRef(null)
  const gainRef     = useRef(null)
  const contextRef  = useRef(null)
  const gainNodeRef = useRef(null)

  // Refs that mirror state — keep fresh for the `ended` listener (created once)
  const queueRef         = useRef([])
  const currentIdxRef    = useRef(-1)
  const shuffleRef       = useRef(false)
  const volumeRef        = useRef(0.8)
  const shuffledOrderRef = useRef([])  // indices into queue[], in shuffle order
  const shuffledPosRef   = useRef(0)   // current position inside shuffledOrder
  const groupsEnabledRef = useRef(false)
  // The queue itself was shuffled group by group (PlaylistDetailPage). Internal per-track
  // shuffle stays off so groups keep their order, but the UI still shows shuffle as on.
  const groupShuffleRef  = useRef(false)
  // The current queue was started with groups on. Not the same as groupsEnabled, which also
  // changes when another playlist's page is just opened.
  const queueGroupedRef  = useRef(false)
  const currentTrackRef  = useRef(null)

  const [queue,        setQueue]        = useState([])
  const [currentIdx,   setCurrentIdx]   = useState(-1)
  const [isPlaying,    setIsPlaying]    = useState(false)
  const [volume,       setVolumeState]  = useState(0.8)
  const [progress,     setProgress]     = useState(0)
  const [duration,     setDuration]     = useState(0)
  const [anchorTrack,  setAnchorTrack]  = useState(null)
  const [shuffle,      setShuffle]      = useState(false)
  const [shuffledOrder,setShuffledOrder]= useState([])
  const [shuffledPos,  setShuffledPos]  = useState(0)
  const [groupsEnabled,setGroupsEnabledState] = useState(false)
  const [groupShuffle, setGroupShuffleState]  = useState(false)
  const restoringRef = useRef(false)
  const persistTimerRef = useRef(null)
  const persistQueueTimerRef = useRef(null)

  // Keep refs in sync every render
  queueRef.current         = queue
  currentIdxRef.current    = currentIdx
  shuffleRef.current       = shuffle
  volumeRef.current        = volume
  shuffledOrderRef.current = shuffledOrder
  shuffledPosRef.current   = shuffledPos
  groupsEnabledRef.current = groupsEnabled

  const currentTrack = queue[currentIdx] ?? null
  currentTrackRef.current = currentTrack

  function ensureAudioElement() {
    if (!audioRef.current) {
      // The iPhone app can supply a stand-in that plays through the native iOS player
      // (mobile/src/platform/nativeAudio.js); everywhere else it is a plain <audio> element.
      audioRef.current = window.nianplayPlatform?.createAudio?.() || new Audio()
      // Audio comes from nianmedia:// (another origin than the UI). Without CORS mode the
      // MediaElementSource → GainNode chain outputs silence for cross-origin media.
      audioRef.current.crossOrigin = 'anonymous'
      audioRef.current.addEventListener('timeupdate', () => {
        skipCutSegmentIfNeeded()
        syncPlaybackClock()
      })
      audioRef.current.addEventListener('loadedmetadata', () => {
        skipCutSegmentIfNeeded()
        syncPlaybackClock()
      })
      audioRef.current.addEventListener('ended', () => { _advanceNext() })
      // Follow the element's real state: the system can pause it on its own (iOS interruptions,
      // phone calls, lock-screen controls), and the UI must not keep showing "playing"
      audioRef.current.addEventListener('play', () => setIsPlaying(true))
      audioRef.current.addEventListener('pause', () => { if (!audioRef.current.ended) setIsPlaying(false) })
      // Native player only: it moved to another song by itself (song ended while the app was in
      // the background, or next/previous on the lock screen) — follow it without reloading audio
      audioRef.current.addEventListener('nativeadvance', (e) => adoptNativeTrack(e.track))
    }
    return audioRef.current
  }

  // iOS can suspend/interrupt the AudioContext when the screen turns off while the <audio>
  // element keeps "playing" — silence, with the UI still showing play (pausing and resuming
  // by hand fixed it). Resume it automatically; if the system keeps refusing, really pause so
  // the state stays truthful and the lock-screen play button brings the sound back.
  const resumeTimerRef = useRef(null)
  function keepAudioContextRunning(attempt = 0) {
    clearTimeout(resumeTimerRef.current)
    const ctx = contextRef.current
    const audio = audioRef.current
    if (!ctx || !audio || audio.paused || ctx.state === 'running') return
    ctx.resume().catch(() => {})
    if (attempt >= 8) {
      audio.pause()
      setIsPlaying(false)
      return
    }
    resumeTimerRef.current = setTimeout(() => keepAudioContextRunning(attempt + 1), 1500)
  }

  function skipCutSegmentIfNeeded() {
    const audio = audioRef.current
    const track = currentTrackRef.current
    if (!audio || !track || audio.skipsCuts) return
    const now = audio.currentTime || 0
    const cut = normalizedCuts(track, audio.duration).find(seg => now >= seg.start && now < seg.end)
    if (!cut) return
    const dur = audio.duration || track.duration || 0
    audio.currentTime = dur ? Math.min(cut.end + 0.05, dur) : cut.end + 0.05
  }

  function syncPlaybackClock() {
    const audio = audioRef.current
    const track = currentTrackRef.current
    if (!audio || !track) return
    const playableDur = playableDuration(track, audio.duration)
    const playableNow = audioToPlayableTime(audio.currentTime, track, audio.duration)
    setDuration(playableDur || audio.duration || 0)
    setProgress(playableDur ? Math.max(0, Math.min(1, playableNow / playableDur)) : 0)
  }

  function ensureAudioContext() {
    if (!contextRef.current) {
      const ctx  = new (window.AudioContext || window.webkitAudioContext)()
      const gain = ctx.createGain()
      gain.connect(ctx.destination)
      ctx.addEventListener('statechange', () => keepAudioContextRunning())
      contextRef.current  = ctx
      gainRef.current     = gain
      gainNodeRef.current = gain
    }
    return { ctx: contextRef.current, gain: gainRef.current }
  }

  // The iPhone app can turn Web Audio off (setting "Equalização no iPhone"): iOS may suspend an
  // AudioContext in the background, which silences playback. Without it the per-track LUFS gain
  // is not applied (iOS ignores audio.volume, so there is no other way to apply it).
  const webAudioEnabled = () => window.nianplayPlatform?.webAudio !== false

  // Routes the <audio> element through the GainNode once (createMediaElementSource is one-way)
  function connectAudioGraph(audio) {
    if (!webAudioEnabled()) return null
    const { gain } = ensureAudioContext()
    gainNodeRef.current = gain
    if (!audio._connected) {
      const source = contextRef.current.createMediaElementSource(audio)
      source.connect(gain)
      audio._connected = true
    }
    return gain
  }

  // Per-track LUFS gain × the app's output level. The iPhone app sets
  // window.nianplayPlatform.outputGain (Perfil → "Volume do NianPlay", 50% by default) because
  // iOS ignores audio.volume — the gain node is the only way to make it quieter there.
  function applyTrackGain(track) {
    // Native player (iPhone): the same gain goes to the AVPlayer volume
    if (audioRef.current?.setGain) { audioRef.current.setGain(track); return }
    if (!gainNodeRef.current) return
    const output = Number(window.nianplayPlatform?.outputGain ?? 1)
    gainNodeRef.current.gain.value = Math.pow(10, ((track?.gain) || 0) / 20) * (Number.isFinite(output) ? output : 1)
  }

  // A context created outside a tap (session restore) or interrupted by the system (iOS
  // background, phone call) stays suspended until resumed — and then outputs nothing
  function resumeAudioContext() {
    const ctx = contextRef.current
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {})
  }

  // Small, frequent: index/time/volume/shuffle. The (large) queue is saved separately
  // by persistQueue() only when it changes.
  function persistState() {
    if (!window.electron?.player || restoringRef.current) return
    window.electron.player.saveState({
      currentIdx: currentIdxRef.current,
      currentTime: audioRef.current?.currentTime || 0,
      volume: volumeRef.current,
      shuffle: shuffleRef.current,
      shuffledOrder: shuffledOrderRef.current,
      shuffledPos: shuffledPosRef.current,
      groupsEnabled: groupsEnabledRef.current,
      groupShuffle: groupShuffleRef.current,
      queueGrouped: queueGroupedRef.current,
    }).catch(() => {})
  }

  function persistQueue() {
    if (!window.electron?.player || restoringRef.current) return
    window.electron.player.saveQueue(queueRef.current || []).catch(() => {})
  }

  // Build a shuffled order starting from the given queue index (keeping groups together, if any)
  function buildShuffleOrder(startIdx, queueLength) {
    let order
    if (queueGroupedRef.current) {
      order = groupedShuffleOrder(queueRef.current, startIdx)
    } else {
      const rest = []
      for (let i = 0; i < queueLength; i++) if (i !== startIdx) rest.push(i)
      order = [startIdx, ...fisherYates(rest)]
    }
    const pos = Math.max(0, order.indexOf(startIdx))
    shuffledOrderRef.current = order
    shuffledPosRef.current   = pos
    setShuffledOrder(order)
    setShuffledPos(pos)
    return order
  }

  // The native player (iPhone) takes the whole track: title/cover for the lock screen, cuts, gain
  function setAudioSource(audio, track) {
    if (audio.setTrack) audio.setTrack(track)
    else audio.src = mediaUrl(track.file_path)
  }

  // The native player advanced by itself: point the queue at the song it is playing now
  function adoptNativeTrack(track) {
    const q = queueRef.current
    if (!track || q.length === 0) return
    let idx = q.indexOf(track)
    if (idx < 0) {
      // Same song as another object (queue edited meanwhile): the first match after the current one
      const from = Math.max(0, currentIdxRef.current)
      for (let i = 1; i <= q.length && idx < 0; i++) {
        const j = (from + i) % q.length
        if (q[j]?.id === track.id) idx = j
      }
    }
    if (idx < 0) return
    currentIdxRef.current = idx
    setCurrentIdx(idx)
    currentTrackRef.current = q[idx]
    if (shuffleRef.current) {
      const pos = shuffledOrderRef.current.indexOf(idx)
      if (pos >= 0) {
        shuffledPosRef.current = pos
        setShuffledPos(pos)
      }
    }
    setIsPlaying(true)
    syncPlaybackClock()
  }

  function _playByIdx(queueIdx) {
    const q = queueRef.current
    if (queueIdx < 0 || queueIdx >= q.length) return
    const track = q[queueIdx]
    if (!audioRef.current) return
    currentIdxRef.current = queueIdx
    setCurrentIdx(queueIdx)
    currentTrackRef.current = track
    setAudioSource(audioRef.current, track)
    applyTrackGain(track)
    resumeAudioContext()
    audioRef.current.volume = volumeRef.current
    audioRef.current.play().then(() => setIsPlaying(true)).catch(console.error)
  }

  // Advance to next, respecting shuffle order
  function _advanceNext() {
    const q = queueRef.current
    if (q.length === 0) return

    if (shuffleRef.current) {
      const order = shuffledOrderRef.current
      const pos   = shuffledPosRef.current
      const nextPos = pos + 1
      if (nextPos >= order.length) {
        // Re-shuffle when the whole list has played
        const newOrder = buildShuffleOrder(order[pos], q.length)
        const after = shuffledPosRef.current + 1
        const first = after < newOrder.length ? after : 0
        shuffledPosRef.current = first
        setShuffledPos(first)
        _playByIdx(newOrder[first])
      } else {
        shuffledPosRef.current = nextPos
        setShuffledPos(nextPos)
        _playByIdx(order[nextPos])
      }
    } else {
      _playByIdx((currentIdxRef.current + 1) % q.length)
    }
  }

  const playTrack = useCallback((track, trackQueue = null) => {
    const q = trackQueue || queueRef.current
    if (trackQueue && trackQueue !== queueRef.current) {
      queueGroupedRef.current = groupsEnabledRef.current
      setQueue(trackQueue)
      queueRef.current = trackQueue
      // A new queue is not group-shuffled unless the caller says so (setGroupShuffle after this)
      groupShuffleRef.current = false
      setGroupShuffleState(false)
    }
    const idx = q.findIndex(t => t.id === track.id)
    const safeIdx = idx >= 0 ? idx : 0

    ensureAudioElement()
    connectAudioGraph(audioRef.current)
    resumeAudioContext()

    setCurrentIdx(safeIdx)
    currentIdxRef.current = safeIdx
    currentTrackRef.current = track

    // Rebuild shuffle order whenever a new track is chosen manually
    if (shuffleRef.current) {
      buildShuffleOrder(safeIdx, q.length)
    }

    setAudioSource(audioRef.current, track)
    applyTrackGain(track)
    audioRef.current.volume = volumeRef.current
    audioRef.current.play().then(() => setIsPlaying(true)).catch(console.error)
  }, [])

  const togglePlay = useCallback(() => {
    if (!audioRef.current) return
    if (isPlaying) {
      audioRef.current.pause()
      setIsPlaying(false)
    } else {
      resumeAudioContext()
      audioRef.current.play().then(() => setIsPlaying(true))
    }
  }, [isPlaying])

  const skipNext = useCallback(() => {
    _advanceNext()
  }, [])

  // Insert track to play immediately after the current track
  // `ahead`: 1 = right after the current track; 2 = after the next one... The iPhone app uses it
  // for Spotify's "Adicionar à fila" (each added track goes after the ones added before it).
  const playNext = useCallback((track, ahead = 1) => {
    const q = [...queueRef.current]
    const idx = currentIdxRef.current < 0 ? 0 : currentIdxRef.current
    const insertAt = Math.min(idx + Math.max(1, ahead), q.length)
    q.splice(insertAt, 0, track)
    setQueue(q)
    queueRef.current = q

    if (shuffleRef.current) {
      // Shift all indices >= insertAt, then insert `ahead` steps after the current shuffle position
      const adjusted = shuffledOrderRef.current.map(i => i >= insertAt ? i + 1 : i)
      adjusted.splice(Math.min(shuffledPosRef.current + Math.max(1, ahead), adjusted.length), 0, insertAt)
      setShuffledOrder(adjusted)
      shuffledOrderRef.current = adjusted
    }
  }, [])

  const playQueueIndex = useCallback((queueIdx) => {
    const q = queueRef.current
    if (queueIdx < 0 || queueIdx >= q.length) return

    if (!audioRef.current) {
      playTrack(q[queueIdx], q)
      return
    }

    if (shuffleRef.current) {
      const pos = shuffledOrderRef.current.findIndex(i => i === queueIdx)
      if (pos >= 0) {
        shuffledPosRef.current = pos
        setShuffledPos(pos)
      } else {
        buildShuffleOrder(queueIdx, q.length)
      }
    }

    _playByIdx(queueIdx)
  }, [playTrack])

  const skipPrev = useCallback(() => {
    const q   = queueRef.current
    if (q.length === 0) return
    if (audioRef.current) {
      const track = currentTrackRef.current
      const playableNow = audioToPlayableTime(audioRef.current.currentTime, track, audioRef.current.duration)
      if (playableNow > 3) {
        audioRef.current.currentTime = playableToAudioTime(0, track, audioRef.current.duration)
        skipCutSegmentIfNeeded()
        syncPlaybackClock()
        return
      }
    }
    if (shuffleRef.current) {
      const pos = shuffledPosRef.current
      if (pos <= 0) {
        if (audioRef.current) {
          const track = currentTrackRef.current
          audioRef.current.currentTime = playableToAudioTime(0, track, audioRef.current.duration)
          skipCutSegmentIfNeeded()
          syncPlaybackClock()
        }
        return
      }
      const prevPos = pos - 1
      shuffledPosRef.current = prevPos
      setShuffledPos(prevPos)
      _playByIdx(shuffledOrderRef.current[prevPos])
      return
    }
    _playByIdx((currentIdxRef.current - 1 + q.length) % q.length)
  }, [])

  const seek = useCallback((ratio) => {
    if (audioRef.current) {
      const track = currentTrackRef.current
      const playableDur = playableDuration(track, audioRef.current.duration)
      audioRef.current.currentTime = playableToAudioTime(ratio * playableDur, track, audioRef.current.duration)
      skipCutSegmentIfNeeded()
      syncPlaybackClock()
    }
  }, [])

  const setVolume = useCallback((v) => {
    setVolumeState(v)
    volumeRef.current = v
    if (audioRef.current) audioRef.current.volume = v
  }, [])

  // Expose a controlled setShuffle that also builds the initial shuffle order
  // The value seen by callers is "shuffle on" = per-track shuffle OR a group-shuffled queue.
  const handleSetShuffle = useCallback((valOrFn) => {
    const current = shuffleRef.current || groupShuffleRef.current
    const newVal = typeof valOrFn === 'function' ? valOrFn(current) : valOrFn
    if (newVal && groupShuffleRef.current) return   // already shuffled (by group)
    if (!newVal) {
      groupShuffleRef.current = false
      setGroupShuffleState(false)
    }
    shuffleRef.current = newVal
    setShuffle(newVal)
    if (newVal && queueRef.current.length > 0) {
      buildShuffleOrder(currentIdxRef.current >= 0 ? currentIdxRef.current : 0, queueRef.current.length)
    }
  }, [])

  const setGroupsEnabled = useCallback((val) => {
    groupsEnabledRef.current = val
    setGroupsEnabledState(val)
  }, [])

  // Mark the current queue as shuffled group by group (call after playTrack with that queue)
  const setGroupShuffle = useCallback((val) => {
    groupShuffleRef.current = Boolean(val)
    setGroupShuffleState(Boolean(val))
  }, [])

  React.useEffect(() => {
    let alive = true
    async function restoreSession() {
      if (!window.electron?.player) return
      restoringRef.current = true
      try {
        const session = await window.electron.player.getSession()
        const saved = { ...(session?.state || {}), queue: session?.queue }
        if (!alive || !Array.isArray(saved.queue) || saved.queue.length === 0) return

        const safeIdx = Math.max(0, Math.min(Number(saved.currentIdx) || 0, saved.queue.length - 1))
        setQueue(saved.queue)
        queueRef.current = saved.queue
        setCurrentIdx(safeIdx)
        currentIdxRef.current = safeIdx
        setVolumeState(typeof saved.volume === 'number' ? saved.volume : 0.8)
        volumeRef.current = typeof saved.volume === 'number' ? saved.volume : 0.8
        setGroupsEnabledState(Boolean(saved.groupsEnabled))
        groupsEnabledRef.current = Boolean(saved.groupsEnabled)
        queueGroupedRef.current = Boolean(saved.queueGrouped ?? saved.groupsEnabled)
        setGroupShuffleState(Boolean(saved.groupShuffle))
        groupShuffleRef.current = Boolean(saved.groupShuffle)
        setShuffle(Boolean(saved.shuffle))
        shuffleRef.current = Boolean(saved.shuffle)
        setShuffledOrder(Array.isArray(saved.shuffledOrder) ? saved.shuffledOrder : [])
        shuffledOrderRef.current = Array.isArray(saved.shuffledOrder) ? saved.shuffledOrder : []
        setShuffledPos(Number(saved.shuffledPos) || 0)
        shuffledPosRef.current = Number(saved.shuffledPos) || 0

        const track = saved.queue[safeIdx]
        currentTrackRef.current = track
        if (track?.file_path) {
          const audio = ensureAudioElement()
          connectAudioGraph(audio)
          setAudioSource(audio, track)
          applyTrackGain(track)
          audio.volume = volumeRef.current
          const resumeAt = Math.max(0, Number(saved.currentTime) || 0)
          audio.addEventListener('loadedmetadata', function setResumeTimeOnce() {
            audio.removeEventListener('loadedmetadata', setResumeTimeOnce)
            audio.currentTime = Math.min(resumeAt, audio.duration || resumeAt)
            skipCutSegmentIfNeeded()
            syncPlaybackClock()
          })
        }
      } catch {}
      finally {
        restoringRef.current = false
      }
    }
    restoreSession()
    return () => { alive = false }
  }, [])

  React.useEffect(() => {
    clearTimeout(persistTimerRef.current)
    persistTimerRef.current = setTimeout(() => persistState(), 350)
    return () => clearTimeout(persistTimerRef.current)
  }, [currentIdx, volume, shuffle, shuffledOrder, shuffledPos, groupsEnabled, groupShuffle, isPlaying])

  React.useEffect(() => {
    clearTimeout(persistQueueTimerRef.current)
    persistQueueTimerRef.current = setTimeout(() => {
      persistQueueTimerRef.current = null
      persistQueue()
    }, 500)
    return () => clearTimeout(persistQueueTimerRef.current)
  }, [queue])

  // Screen off/on and app background/foreground are when iOS interrupts the AudioContext
  React.useEffect(() => {
    const onVisibility = () => keepAudioContextRunning()
    document.addEventListener('visibilitychange', onVisibility)
    return () => { document.removeEventListener('visibilitychange', onVisibility); clearTimeout(resumeTimerRef.current) }
  }, [])

  React.useEffect(() => {
    function handleBeforeUnload() {
      persistState()
      // A queue change may still be waiting on its debounce
      if (persistQueueTimerRef.current) persistQueue()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])

  // Keep the resume position fresh while playing (state only — the queue is not resent)
  React.useEffect(() => {
    if (!queue.length || !isPlaying) return
    const id = setInterval(() => persistState(), 5000)
    return () => clearInterval(id)
  }, [queue.length, isPlaying])

  const updateQueuedTrack = useCallback((updatedTrack) => {
    if (!updatedTrack?.id) return
    const nextQueue = queueRef.current.map(t => t.id === updatedTrack.id ? { ...t, ...updatedTrack } : t)
    queueRef.current = nextQueue
    setQueue(nextQueue)
    const current = nextQueue[currentIdxRef.current]
    if (current?.id === updatedTrack.id) {
      currentTrackRef.current = current
      applyTrackGain(current)
      skipCutSegmentIfNeeded()
      syncPlaybackClock()
    }
  }, [])

  // Upcoming queue: tracks that will play next (in shuffled or normal order)
  const upcomingItems = useMemo(() => {
    if (queue.length === 0) return []
    if (shuffle && shuffledOrder.length > 0) {
      return shuffledOrder.slice(shuffledPos + 1)
        .map(i => ({ track: queue[i], queueIndex: i }))
        .filter(item => item.track)
    }
    if (currentIdx < 0) return []
    const after = []
    for (let i = 1; i < queue.length; i++) {
      const queueIndex = (currentIdx + i) % queue.length
      after.push({ track: queue[queueIndex], queueIndex })
    }
    return after
  }, [queue, shuffle, shuffledOrder, shuffledPos, currentIdx])

  const upcomingTracks = useMemo(() => upcomingItems.map(item => item.track), [upcomingItems])

  // Native player (iPhone): it keeps the next songs so it can advance while JS is frozen in the background
  React.useEffect(() => {
    audioRef.current?.setUpcoming?.(upcomingTracks)
  }, [upcomingTracks, currentTrack])

  const value = useMemo(() => ({
    queue, setQueue,
    currentTrack, currentIdx,
    isPlaying,
    volume,
    shuffle: shuffle || groupShuffle, setShuffle: handleSetShuffle,
    shuffledOrder, shuffledPos,
    upcomingTracks,
    anchorTrack, setAnchorTrack,
    groupsEnabled, setGroupsEnabled,
    groupShuffle, setGroupShuffle,
    playTrack, playNext, playQueueIndex, togglePlay, skipNext, skipPrev, seek, setVolume,
    updateQueuedTrack,
    upcomingItems,
    gainNode: gainRef,
    audioContext: contextRef,
  }), [
    queue, currentTrack, currentIdx, isPlaying, volume, shuffle, shuffledOrder, shuffledPos,
    upcomingTracks, upcomingItems, anchorTrack, groupsEnabled, groupShuffle,
    handleSetShuffle, setGroupsEnabled, setGroupShuffle, playTrack, playNext, playQueueIndex, togglePlay,
    skipNext, skipPrev, seek, setVolume, updateQueuedTrack,
  ])

  const progressValue = useMemo(() => ({ progress, duration }), [progress, duration])

  return (
    <PlayerContext.Provider value={value}>
      <PlayerProgressContext.Provider value={progressValue}>
        {children}
      </PlayerProgressContext.Provider>
    </PlayerContext.Provider>
  )
}

export function usePlayer() {
  const ctx = useContext(PlayerContext)
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider')
  return ctx
}

// Only for components that display the playback position (progress bars, timers)
export function usePlayerProgress() {
  const ctx = useContext(PlayerProgressContext)
  if (!ctx) throw new Error('usePlayerProgress must be used inside PlayerProvider')
  return ctx
}
