import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Play, Pause, Trash2, ZoomIn, ZoomOut, Headphones, Loader2 } from 'lucide-react'
import { usePlayer } from '../store/PlayerContext'
import { mediaUrl } from '../utils/covers'
import { cleanCuts, formatPrecise, parseTime } from '../utils/cuts'

const HEIGHT = 96            // px of the bar (waveform + ruler)
const RULER = 16
const MIN_CUT = 0.1          // seconds
const DRAG_START = 4         // px moved before a click becomes a new cut
const ZOOMS = [1, 2, 4, 8, 16]
const RULER_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600]

// Time field: commits on Enter/blur; an invalid value goes back to the previous one
function TimeInput({ value, onCommit, label }) {
  const [text, setText] = useState(null)   // null = not being edited
  function commit() {
    const t = parseTime(text)
    if (text !== null && t !== null) onCommit(t)
    setText(null)
  }
  return (
    <input
      aria-label={label}
      value={text ?? formatPrecise(value)}
      onFocus={e => { setText(formatPrecise(value)); e.target.select() }}
      onChange={e => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
      className="w-[68px] bg-surface-900/50 border border-white/8 rounded-lg px-2 py-1 text-xs font-mono text-brand-400 text-center focus:outline-none focus:border-brand-600/60"
    />
  )
}

// Visual editor: the bar is the ORIGINAL audio from start to end (cuts are never discounted here).
// Plays through the main player when this track is the current one, otherwise on its own.
export default function CutEditor({ track, cuts, onChange }) {
  const player = usePlayer()
  const { currentTrack, isPlaying, togglePlay, volume, getAudioElement, openCutEditor, closeCutEditor } = player
  const isCurrent = currentTrack?.id === track.id && Boolean(getAudioElement())
  const hasFile = Boolean(track.file_path)

  const [duration, setDuration] = useState(Number(track.duration) || 0)
  const [peaks,    setPeaks]    = useState(null)
  const [loading,  setLoading]  = useState(hasFile)
  const [zoom,     setZoom]     = useState(1)
  const [width,    setWidth]    = useState(0)      // visible width of the bar
  const [ownPlaying, setOwnPlaying] = useState(false)
  const [skipping, setSkipping] = useState(true)   // skip the cuts while listening
  const [mark,     setMark]     = useState(null)   // "Início aqui" waiting for its end
  const [draft,    setDraft]    = useState(null)   // region being dragged
  const [error,    setError]    = useState('')

  const ownRef      = useRef(null)
  const scrollRef   = useRef(null)
  const canvasRef   = useRef(null)
  const barRef      = useRef(null)
  const headRef     = useRef(null)
  const clockRef    = useRef(null)
  const dragRef     = useRef(null)
  const insideRef   = useRef(false)   // the user chose a point inside a cut: let it play
  const pausedMain  = useRef(false)
  const live        = useRef({})
  const playing = isCurrent ? isPlaying : ownPlaying
  const total = width * zoom          // full width of the bar in px
  live.current = { cuts, skipping, playing, duration, total, isPlaying, togglePlay }

  const audio = useCallback(() => isCurrent ? getAudioElement() : ownRef.current, [isCurrent, getAudioElement])

  // ── Audio source ──
  useEffect(() => {
    if (!hasFile) return
    if (isCurrent) {
      openCutEditor(track)
      return () => closeCutEditor()
    }
    let alive = true
    const el = new Audio()
    ownRef.current = el
    el.addEventListener('ended', () => setOwnPlaying(false))
    const precise = window.electron?.audio?.precise?.(track.file_path) ?? Promise.resolve(null)
    precise.catch(() => null).then(p => { if (alive) el.src = mediaUrl(p || track.file_path) })
    return () => {
      alive = false
      el.pause()
      el.removeAttribute('src')
      el.load()
      ownRef.current = null
      setOwnPlaying(false)
    }
  }, [track.id, isCurrent])

  useEffect(() => {
    if (ownRef.current) ownRef.current.volume = Math.min(1, volume * Math.pow(10, (track.gain || 0) / 20))
  }, [volume, isCurrent])

  // The main player was paused to listen here: give it back
  useEffect(() => () => {
    if (pausedMain.current && !live.current.isPlaying) live.current.togglePlay()
  }, [])

  useEffect(() => {
    if (!hasFile) return
    let alive = true
    const job = window.electron?.audio?.waveform?.(track.file_path) ?? Promise.resolve(null)
    job.catch(() => null).then(res => {
      if (!alive) return
      if (res?.data?.length) setPeaks(res)
      setLoading(false)
    })
    return () => { alive = false }
  }, [track.id])

  // ── Playhead, clock and cut skipping (outside React: runs every frame) ──
  useEffect(() => {
    let raf
    const step = () => {
      raf = requestAnimationFrame(step)
      const el = audio()
      if (!el) return
      const { cuts: list, skipping: skip, duration: dur, total: px, playing: on } = live.current
      if (Number.isFinite(el.duration) && el.duration > 0 && Math.abs(el.duration - dur) > 0.01) setDuration(el.duration)
      const t = el.currentTime
      const cut = list.find(c => t >= c.start && t < c.end)
      if (!cut) insideRef.current = false
      else if (skip && on && !el.seeking && !insideRef.current && !dragRef.current) {
        el.currentTime = Math.min(cut.end, el.duration || cut.end)
        return
      }
      const x = dur ? (t / dur) * px : 0
      if (headRef.current) headRef.current.style.transform = `translateX(${x}px)`
      if (clockRef.current) clockRef.current.textContent = formatPrecise(t)
      // Zoomed in: turn the "page" when the playhead leaves the visible part
      const box = scrollRef.current
      if (box && on && !el.seeking && !dragRef.current && (x < box.scrollLeft || x > box.scrollLeft + box.clientWidth)) {
        box.scrollLeft = x - box.clientWidth * 0.1
      }
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [audio])

  // ── Drawing ──
  useEffect(() => {
    const box = scrollRef.current
    if (!box) return
    const ro = new ResizeObserver(() => setWidth(box.clientWidth))
    ro.observe(box)
    setWidth(box.clientWidth)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !total) return
    const scale = Math.min(window.devicePixelRatio || 1, 16000 / total)   // canvas size limit
    canvas.width = Math.round(total * scale)
    canvas.height = Math.round(HEIGHT * scale)
    const g = canvas.getContext('2d')
    g.scale(scale, scale)
    const mid = (HEIGHT - RULER) / 2
    g.fillStyle = 'rgba(251,191,36,0.6)'
    if (peaks && duration) {
      const { data, perSecond } = peaks
      const loudest = data.reduce((m, v) => Math.max(m, v), 1)   // quiet tracks also fill the bar
      const perBar = (duration * perSecond * 3) / total   // a bar each 3 px
      for (let x = 0, i = 0; x < total; x += 3, i++) {
        let max = 0
        const to = Math.max(Math.floor((i + 1) * perBar), Math.floor(i * perBar) + 1)
        for (let k = Math.floor(i * perBar); k < to && k < data.length; k++) if (data[k] > max) max = data[k]
        const h = Math.max(1, (max / loudest) * (mid - 3))
        g.fillRect(x, mid - h, 2, h * 2)
      }
    } else {
      g.fillStyle = 'rgba(255,255,255,0.12)'
      g.fillRect(0, mid - 1, total, 2)
    }
    if (duration) {
      const every = RULER_STEPS.find(s => (s / duration) * total >= 56) || 1200
      g.font = '10px sans-serif'
      for (let t = 0; t < duration; t += every) {
        const x = (t / duration) * total
        g.fillStyle = 'rgba(255,255,255,0.15)'
        g.fillRect(x, HEIGHT - RULER, 1, 4)
        g.fillStyle = 'rgba(255,255,255,0.4)'
        if (x + 26 < total) g.fillText(formatPrecise(t).slice(0, -2), x + 3, HEIGHT - 3)
      }
    }
  }, [peaks, duration, total])

  // ── Actions ──
  const currentTime = () => audio()?.currentTime || 0

  function seek(t) {
    const el = audio()
    if (!el) return
    insideRef.current = cuts.some(c => t >= c.start && t < c.end)
    el.currentTime = Math.max(0, Math.min(t, duration || t))
  }

  function toggle() {
    if (isCurrent) { togglePlay(); return }
    const el = ownRef.current
    if (!el) return
    if (ownPlaying) { el.pause(); setOwnPlaying(false); return }
    if (isPlaying) { togglePlay(); pausedMain.current = true }
    el.play().then(() => setOwnPlaying(true)).catch(() => setError('Não foi possível tocar esta música.'))
  }

  function changeZoom(dir) {
    const next = ZOOMS[ZOOMS.indexOf(zoom) + dir]
    if (!next) return
    const at = duration ? currentTime() / duration : 0
    setZoom(next)
    // Keep the playhead in the middle after the bar grows/shrinks
    requestAnimationFrame(() => {
      const box = scrollRef.current
      if (box) box.scrollLeft = at * box.clientWidth * next - box.clientWidth / 2
    })
  }

  function addCut(start, end) {
    setError('')
    onChange(cleanCuts([...cuts, { start, end }], duration))
  }

  function markEnd() {
    const t = currentTime()
    if (mark === null) { setError('Marque primeiro o início do corte.'); return }
    if (t - mark < MIN_CUT) { setError('O fim precisa ficar depois do início.'); return }
    addCut(mark, t)
    setMark(null)
  }

  // New start/end of a cut, kept between its neighbours
  function moveEdge(index, side, t) {
    const cut = cuts[index]
    if (!cut) return
    const next = side === 'start'
      ? { ...cut, start: Math.max(cuts[index - 1]?.end ?? 0, Math.min(t, cut.end - MIN_CUT)) }
      : { ...cut, end: Math.min(cuts[index + 1]?.start ?? (duration || Infinity), Math.max(t, cut.start + MIN_CUT)) }
    onChange(cuts.map((c, i) => i === index ? next : c))
  }

  // Hear the result: 3 s before the cut, then the jump
  function hear(cut) {
    setSkipping(true)
    seek(Math.max(0, cut.start - 3))
    insideRef.current = false
    if (!playing) toggle()
  }

  // ── Mouse on the bar: click = go there, drag = new cut, drag an edge = adjust ──
  const timeAt = e => {
    const box = barRef.current.getBoundingClientRect()
    return Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * duration
  }

  function onPointerDown(e) {
    if (e.button !== 0 || !duration) return
    e.preventDefault()
    barRef.current.setPointerCapture(e.pointerId)
    const edge = e.target.dataset?.edge
    dragRef.current = edge
      ? { edge, index: Number(e.target.dataset.index) }
      : { x: e.clientX, from: timeAt(e), moved: false }
  }

  function onPointerMove(e) {
    const drag = dragRef.current
    if (!drag) return
    const t = timeAt(e)
    if (drag.edge) { moveEdge(drag.index, drag.edge, t); return }
    if (!drag.moved && Math.abs(e.clientX - drag.x) < DRAG_START) return
    drag.moved = true
    drag.to = t
    setDraft({ start: Math.min(drag.from, t), end: Math.max(drag.from, t) })
  }

  function onPointerUp(e) {
    const drag = dragRef.current
    dragRef.current = null
    setDraft(null)
    if (!drag || e.type === 'pointercancel') return
    if (drag.edge) onChange(cleanCuts(cuts, duration))
    else if (!drag.moved) seek(drag.from)
    else if (Math.abs(drag.to - drag.from) >= MIN_CUT) addCut(Math.min(drag.from, drag.to), Math.max(drag.from, drag.to))
  }

  const pct = t => duration ? `${(t / duration) * 100}%` : '0%'

  return (
    <div className="rounded-xl border border-white/8 bg-surface-900/30 p-3 flex flex-col gap-3">
      {/* Barra */}
      <div ref={scrollRef} className="overflow-x-auto rounded-lg bg-surface-900/60 border border-white/6">
        <div
          ref={barRef}
          data-testid="cut-bar"
          className="relative select-none cursor-pointer touch-none"
          style={{ width: total || '100%', height: HEIGHT }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <canvas ref={canvasRef} className="absolute inset-0 pointer-events-none" style={{ width: total, height: HEIGHT }} />
          {cuts.map((cut, i) => (
            <div
              key={i}
              className="absolute top-0 bg-red-500/30 border-x-2 border-red-400"
              style={{ left: pct(cut.start), width: pct(cut.end - cut.start), height: HEIGHT - RULER }}
            >
              <div data-edge="start" data-index={i} title="Arraste para ajustar o início"
                className="absolute inset-y-0 -left-[7px] w-3 cursor-ew-resize" />
              <div data-edge="end" data-index={i} title="Arraste para ajustar o fim"
                className="absolute inset-y-0 -right-[7px] w-3 cursor-ew-resize" />
            </div>
          ))}
          {draft && (
            <div className="absolute top-0 bg-red-400/40 border-x border-red-300 pointer-events-none"
              style={{ left: pct(draft.start), width: pct(draft.end - draft.start), height: HEIGHT - RULER }} />
          )}
          {mark !== null && (
            <div className="absolute top-0 w-0.5 bg-red-300 pointer-events-none" style={{ left: pct(mark), height: HEIGHT - RULER }} />
          )}
          <div ref={headRef} className="absolute top-0 left-0 w-0.5 bg-white pointer-events-none" style={{ height: HEIGHT - RULER }} />
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-white/40 pointer-events-none">
              <Loader2 size={13} className="animate-spin" /> Desenhando o som...
            </div>
          )}
        </div>
      </div>

      {/* Controles */}
      <div className="flex items-center gap-2 flex-wrap">
        <button onClick={toggle} disabled={!hasFile} title={playing ? 'Pausar' : 'Tocar'}
          className="w-8 h-8 rounded-full bg-brand-600 hover:bg-brand-500 text-white flex items-center justify-center shrink-0 disabled:opacity-40">
          {playing ? <Pause size={14} /> : <Play size={14} className="ml-0.5" />}
        </button>
        <span className="text-xs font-mono text-white/60">
          <span ref={clockRef} className="text-white/90">0:00.0</span> / {formatPrecise(duration)}
        </span>
        <div className="flex-1" />
        <button onClick={() => { setMark(currentTime()); setError('') }} disabled={!hasFile} className="btn-secondary text-xs !px-2.5 !py-1.5">Início aqui</button>
        <button onClick={markEnd} disabled={!hasFile} className="btn-secondary text-xs !px-2.5 !py-1.5">Fim aqui</button>
        <button onClick={() => changeZoom(-1)} disabled={zoom === ZOOMS[0]} title="Afastar" className="btn-ghost !p-1.5 disabled:opacity-30"><ZoomOut size={14} /></button>
        <button onClick={() => changeZoom(1)} disabled={zoom === ZOOMS[ZOOMS.length - 1]} title="Aproximar" className="btn-ghost !p-1.5 disabled:opacity-30"><ZoomIn size={14} /></button>
      </div>

      {mark !== null && <p className="text-xs text-white/50">Início marcado em <span className="font-mono text-brand-400">{formatPrecise(mark)}</span>. Vá até o fim do trecho e clique em "Fim aqui".</p>}
      {error && <p className="text-xs text-red-300">{error}</p>}

      {/* Lista */}
      {cuts.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          {cuts.map((cut, i) => (
            <div key={i} className="flex items-center gap-2 rounded-xl bg-surface-700/60 border border-white/6 px-3 py-1.5">
              <span className="text-xs text-white/65">Pular de</span>
              <TimeInput label="Início do corte" value={cut.start} onCommit={t => moveEdge(i, 'start', t)} />
              <span className="text-xs text-white/65">até</span>
              <TimeInput label="Fim do corte" value={cut.end} onCommit={t => moveEdge(i, 'end', t)} />
              <div className="flex-1" />
              {hasFile && (
                <button onClick={() => hear(cut)} title="Ouvir como fica: começa 3 segundos antes do corte"
                  className="flex items-center gap-1 text-xs text-white/45 hover:text-brand-400 transition-colors px-1">
                  <Headphones size={12} /> Ouvir
                </button>
              )}
              <button onClick={() => onChange(cuts.filter((_, k) => k !== i))} title="Remover corte"
                className="p-1 rounded-lg text-white/30 hover:text-red-300 hover:bg-red-500/10 transition-all">
                <Trash2 size={12} />
              </button>
            </div>
          ))}
          <label className="flex items-center gap-2 text-xs text-white/45 cursor-pointer mt-1">
            <input type="checkbox" checked={skipping} onChange={e => setSkipping(e.target.checked)} />
            Pular os cortes ao ouvir aqui
          </label>
        </div>
      ) : null}
      <p className="text-xs text-white/30 leading-relaxed">
        {hasFile
          ? 'Clique na barra para ir até aquele momento. Arraste sobre ela para marcar um corte e puxe as bordas para ajustar. O arquivo original não muda.'
          : 'Esta música ainda não foi baixada: dá para marcar os cortes na barra, mas não para ouvir.'}
      </p>
    </div>
  )
}
