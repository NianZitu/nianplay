import React, { createContext, useContext, useRef, useState, useCallback, useMemo } from 'react'
import { mediaUrl } from '../utils/covers'
import { normalizedCuts, playableDuration, audioToPlayableTime, playableToAudioTime } from '../utils/cuts'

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

// VBR MP3 seeks land in the wrong place, so tracks with cuts play an exact copy (main/preciseAudio.js)
const canBePrecise = track => /\.mp3$/i.test(track?.file_path || '') && Boolean(window.electron?.audio?.precise)
const needsPrecise = track => canBePrecise(track) && track.cut_segments?.length > 0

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
  const loadTokenRef     = useRef(0)      // changes on every source change: older loads give up
  const pendingLoadRef   = useRef(null)   // { play } while the exact copy is being prepared
  const cutTimerRef      = useRef(null)
  const editingCutsRef   = useRef(null)   // id of the track open in the cut editor, which does the skipping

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
      audioRef.current = new Audio()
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
    }
    return audioRef.current
  }

  function skipCutSegmentIfNeeded() {
    const audio = audioRef.current
    const track = currentTrackRef.current
    if (!audio || !track) return
    clearTimeout(cutTimerRef.current)
    if (editingCutsRef.current === track.id) return
    const now = audio.currentTime || 0
    const cuts = normalizedCuts(track, audio.duration)
    const cut = cuts.find(seg => now >= seg.start && now < seg.end)
    if (!cut) {
      // timeupdate only comes every ~250 ms: aim at the exact start of the next cut
      const wait = (cuts.find(seg => seg.start > now)?.start ?? Infinity) - now
      if (!audio.paused && wait < 0.5) cutTimerRef.current = setTimeout(skipCutSegmentIfNeeded, Math.max(5, wait * 1000))
      return
    }
    const dur = audio.duration || track.duration || 0
    audio.currentTime = dur ? Math.min(cut.end + 0.01, dur) : cut.end + 0.01
  }

  // Put a track in the audio element. `at` = position in the original audio.
  function loadSource(track, { play = true, at = 0, precise = needsPrecise(track) } = {}) {
    const audio = audioRef.current
    const token = ++loadTokenRef.current
    const start = (filePath) => {
      if (token !== loadTokenRef.current) return
      const wantPlay = pendingLoadRef.current ? pendingLoadRef.current.play : play
      pendingLoadRef.current = null
      const begin = () => { if (wantPlay) audio.play().then(() => setIsPlaying(true)).catch(console.error) }
      audio._precise = filePath !== track.file_path
      audio.src = mediaUrl(filePath)
      if (!at) return begin()
      audio.addEventListener('loadedmetadata', () => {
        if (token !== loadTokenRef.current) return
        audio.currentTime = Math.min(at, audio.duration || at)
        skipCutSegmentIfNeeded()
        syncPlaybackClock()
        begin()
      }, { once: true })
    }
    pendingLoadRef.current = null
    if (!precise) return start(track.file_path)
    // The first time the copy takes a moment; the previous track must not keep playing meanwhile
    pendingLoadRef.current = { play }
    audio.pause()
    window.electron.audio.precise(track.file_path).then(p => start(p || track.file_path), () => start(track.file_path))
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
      contextRef.current  = ctx
      gainRef.current     = gain
      gainNodeRef.current = gain
    }
    return { ctx: contextRef.current, gain: gainRef.current }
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

  function _playByIdx(queueIdx) {
    const q = queueRef.current
    if (queueIdx < 0 || queueIdx >= q.length) return
    const track = q[queueIdx]
    if (!audioRef.current) return
    currentIdxRef.current = queueIdx
    setCurrentIdx(queueIdx)
    currentTrackRef.current = track
    if (gainNodeRef.current) gainNodeRef.current.gain.value = Math.pow(10, (track.gain || 0) / 20)
    audioRef.current.volume = volumeRef.current
    loadSource(track)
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

    const { gain } = ensureAudioContext()
    gainNodeRef.current = gain
    if (!audioRef.current._connected) {
      const source = contextRef.current.createMediaElementSource(audioRef.current)
      source.connect(gain)
      audioRef.current._connected = true
    }

    setCurrentIdx(safeIdx)
    currentIdxRef.current = safeIdx
    currentTrackRef.current = track

    // Rebuild shuffle order whenever a new track is chosen manually
    if (shuffleRef.current) {
      buildShuffleOrder(safeIdx, q.length)
    }

    gain.gain.value = Math.pow(10, (track.gain || 0) / 20)
    audioRef.current.volume = volumeRef.current
    loadSource(track)
  }, [])

  const togglePlay = useCallback(() => {
    if (!audioRef.current) return
    if (pendingLoadRef.current) {   // still preparing the file: just change what happens after
      pendingLoadRef.current.play = !pendingLoadRef.current.play
      setIsPlaying(pendingLoadRef.current.play)
      return
    }
    if (isPlaying) {
      audioRef.current.pause()
      setIsPlaying(false)
    } else {
      audioRef.current.play().then(() => setIsPlaying(true))
    }
  }, [isPlaying])

  const skipNext = useCallback(() => {
    _advanceNext()
  }, [])

  // Insert track to play immediately after the current track
  const playNext = useCallback((track) => {
    const q = [...queueRef.current]
    const idx = currentIdxRef.current < 0 ? 0 : currentIdxRef.current
    const insertAt = idx + 1
    q.splice(insertAt, 0, track)
    setQueue(q)
    queueRef.current = q

    if (shuffleRef.current) {
      // Shift all indices >= insertAt, then insert at shuffledPos + 1
      const adjusted = shuffledOrderRef.current.map(i => i >= insertAt ? i + 1 : i)
      adjusted.splice(shuffledPosRef.current + 1, 0, insertAt)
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
          const { gain } = ensureAudioContext()
          gainNodeRef.current = gain
          if (!audio._connected) {
            const source = contextRef.current.createMediaElementSource(audio)
            source.connect(gain)
            audio._connected = true
          }
          gain.gain.value = Math.pow(10, (track.gain || 0) / 20)
          audio.volume = volumeRef.current
          loadSource(track, { play: false, at: Math.max(0, Number(saved.currentTime) || 0) })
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
      if (gainNodeRef.current) {
        gainNodeRef.current.gain.value = Math.pow(10, (current.gain || 0) / 20)
      }
      if (needsPrecise(current)) switchToPrecise(current)   // first cut of the track that is playing
      skipCutSegmentIfNeeded()
      syncPlaybackClock()
    }
  }, [])

  // Swap the current track's file for its exact copy, keeping position and play/pause
  function switchToPrecise(track) {
    const audio = audioRef.current
    if (!audio || audio._precise || pendingLoadRef.current || !canBePrecise(track)) return
    loadSource(track, { play: !audio.paused, at: audio.currentTime, precise: true })
  }

  const getAudioElement = useCallback(() => audioRef.current, [])

  // While the editor is open for the current track it decides what is skipped (unsaved cuts)
  const openCutEditor = useCallback((track) => {
    editingCutsRef.current = track.id
    clearTimeout(cutTimerRef.current)
    switchToPrecise(track)
  }, [])
  const closeCutEditor = useCallback(() => {
    editingCutsRef.current = null
    skipCutSegmentIfNeeded()
    syncPlaybackClock()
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
    getAudioElement, openCutEditor, closeCutEditor,
    upcomingItems,
    gainNode: gainRef,
    audioContext: contextRef,
  }), [
    queue, currentTrack, currentIdx, isPlaying, volume, shuffle, shuffledOrder, shuffledPos,
    upcomingTracks, upcomingItems, anchorTrack, groupsEnabled, groupShuffle,
    handleSetShuffle, setGroupsEnabled, setGroupShuffle, playTrack, playNext, playQueueIndex, togglePlay,
    skipNext, skipPrev, seek, setVolume, updateQueuedTrack,
    getAudioElement, openCutEditor, closeCutEditor,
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
