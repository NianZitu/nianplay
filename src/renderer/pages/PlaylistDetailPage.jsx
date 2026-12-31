import React, { useState, useEffect, useRef, useMemo } from 'react'
import {
  ArrowLeft, Play, Shuffle, SlidersHorizontal, Plus,
  Trash2, Loader2, CheckCircle2, AlertCircle,
  X, Search, ExternalLink, Pencil, Check, ListPlus, Settings2, Download,
  DownloadCloud, AlertTriangle, FolderOpen, Tag, Folder, ChevronDown, GripVertical,
  Youtube, Link2, Save, Bot,
} from 'lucide-react'
import { doc, getDoc } from 'firebase/firestore'
import { db, playlistCloudId } from '../firebase'
import { useAuth } from '../contexts/AuthContext'
import { canonicalUrl, youtubeVideoId, linkProblem } from '../utils/mediaUrl'
import { usePlayer } from '../store/PlayerContext'
import MaestroModal from '../components/MaestroModal'
import VirtualRows from '../components/VirtualRows'
import { useDragReorder } from '../hooks/useDragReorder'
import { moveItem } from '../utils/cloudOrder'
import { listCoverSrc, coverSrc } from '../utils/covers'

// Flat track list is virtualized: each slot is a 58px row + 2px gap. Keep in sync with the row markup.
const FLAT_ROW_SLOT = 60
// "Adicionar faixas" modal list: 53px row + 4px gap
const ADD_ROW_SLOT = 57

function YoutubeExportModal({ playlist, onClose, onDone }) {
  const [privacy, setPrivacy] = useState('private')
  const [running, setRunning] = useState(false)
  const [result,  setResult]  = useState(null)

  async function handleExport() {
    if (!window.electron) return
    setRunning(true)
    setResult(null)
    const res = await window.electron.youtube.exportPlaylist({ playlistId: playlist.id, privacyStatus: privacy })
    setRunning(false)
    setResult(res)
    if (res?.ok) onDone?.(res)
  }

  const options = [
    { id: 'private',  label: 'Privada' },
    { id: 'unlisted', label: 'Não listada' },
    { id: 'public',   label: 'Pública' },
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-surface-800 border border-white/10 rounded-2xl p-6 w-[440px] flex flex-col gap-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Youtube size={17} className="text-red-400" /> Exportar para YouTube
          </h2>
          <button onClick={onClose} disabled={running} className="btn-ghost p-1 text-white/40"><X size={16} /></button>
        </div>

        <p className="text-xs text-white/40">
          Cria uma playlist no seu canal usando os links do YouTube salvos nas músicas.
        </p>

        <div>
          <label className="text-xs text-white/40 mb-2 block">Privacidade</label>
          <div className="grid grid-cols-3 gap-2">
            {options.map(opt => (
              <button
                key={opt.id}
                onClick={() => setPrivacy(opt.id)}
                disabled={running}
                className={`px-3 py-2 rounded-lg text-xs border transition-all ${privacy === opt.id ? 'bg-brand-600/30 border-brand-500/50 text-brand-200' : 'border-white/10 text-white/50 hover:text-white hover:bg-white/5'}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {result?.error && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-xs text-red-300">
            {result.error}
          </div>
        )}

        {result?.ok && (
          <div className="rounded-lg bg-green-500/10 border border-green-500/20 px-3 py-2 text-xs text-green-300">
            Playlist criada com {result.added} vídeos.
            {result.skipped > 0 ? ` ${result.skipped} faixa(s) sem link foram ignoradas.` : ''}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button onClick={onClose} disabled={running} className="btn-ghost px-4 py-2 text-sm">Fechar</button>
          <button onClick={handleExport} disabled={running} className="btn-primary px-4 py-2 text-sm flex items-center gap-2">
            {running ? <><Loader2 size={14} className="animate-spin" /> Enviando...</> : <><Youtube size={14} /> Criar no YouTube</>}
          </button>
        </div>
      </div>
    </div>
  )
}

function EqualizeModal({ playlist, tracks, onClose }) {
  const [anchorId,  setAnchorId]  = useState(tracks[0]?.id || '')
  const [running,   setRunning]   = useState(false)
  const [progress,  setProgress]  = useState(null)
  const [result,    setResult]    = useState(null)
  const unsubRef = useRef(null)

  useEffect(() => {
    if (!window.electron) return
    unsubRef.current = window.electron.lufs.onProgress(data => setProgress(data))
    return () => unsubRef.current?.()
  }, [])

  async function handleEqualize() {
    if (!anchorId || !window.electron) return
    setRunning(true)
    setResult(null)
    const res = await window.electron.lufs.equalizePlaylist(anchorId, playlist.id)
    setRunning(false)
    setResult(res)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-surface-800 border border-white/10 rounded-2xl p-6 w-[480px] flex flex-col gap-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <SlidersHorizontal size={16} className="text-brand-400" />
            Equalizar Playlist
          </h2>
          <button onClick={onClose} disabled={running} className="btn-ghost p-1 text-white/40"><X size={16} /></button>
        </div>

        <p className="text-xs text-white/40">
          Analisa o volume LUFS de cada faixa e ajusta o ganho de reprodução para que
          todas soem no mesmo nível da faixa âncora. Nenhum arquivo é modificado.
        </p>

        <div>
          <label className="text-xs text-white/40 mb-1.5 block">Faixa âncora (referência de volume)</label>
          <select
            value={anchorId}
            onChange={e => setAnchorId(e.target.value)}
            disabled={running}
            className="input-base w-full text-sm"
          >
            {tracks.map(t => (
              <option key={t.id} value={t.id}>{t.title} — {t.artist}</option>
            ))}
          </select>
        </div>

        {(running || progress) && (
          <div className="bg-surface-700/60 rounded-lg p-3 flex flex-col gap-1.5 text-xs">
            {progress?.phase === 'measuring_anchor' && (
              <p className="text-white/60 flex items-center gap-1.5">
                <Loader2 size={11} className="animate-spin" /> Medindo faixa âncora...
              </p>
            )}
            {progress?.phase === 'measuring' && (
              <>
                <p className="text-white/60 flex items-center gap-1.5">
                  <Loader2 size={11} className="animate-spin" />
                  Analisando: <span className="text-white truncate max-w-xs">{progress.title}</span>
                </p>
                <div className="h-1 bg-white/10 rounded-full overflow-hidden mt-1">
                  <div className="h-full bg-brand-500 transition-all" style={{ width: `${((progress.done) / (progress.total)) * 100}%` }} />
                </div>
                <p className="text-white/30">{progress.done} / {progress.total}</p>
              </>
            )}
            {progress?.phase === 'done' && (
              <p className="text-green-400 flex items-center gap-1.5">
                <CheckCircle2 size={11} /> Concluído — âncora: {progress.anchorLufs?.toFixed(1)} LUFS
              </p>
            )}
          </div>
        )}

        {result && !result.error && (
          <div className="bg-green-500/10 border border-green-500/20 rounded-lg px-3 py-2 text-xs text-green-300">
            Ganho ajustado em todas as faixas. Reinicie a reprodução para aplicar.
          </div>
        )}
        {result?.error && (
          <div className="bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2 text-xs text-red-300">
            Erro: {result.error}
          </div>
        )}

        <div className="flex gap-2 justify-end">
          <button onClick={onClose} disabled={running} className="btn-ghost px-4 py-2 text-sm disabled:opacity-40">
            {result ? 'Fechar' : 'Cancelar'}
          </button>
          {!result && (
            <button onClick={handleEqualize} disabled={running || !anchorId} className="btn-primary px-4 py-2 text-sm disabled:opacity-40 flex items-center gap-2">
              {running ? <><Loader2 size={13} className="animate-spin" /> Analisando...</> : 'Equalizar'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function AddTracksModal({ playlistId, currentTrackIds, onClose, onAdded }) {
  const [allTracks, setAllTracks] = useState([])
  const [search,    setSearch]    = useState('')
  const [added,     setAdded]     = useState(new Set(currentTrackIds)) // persists adds during session
  const [adding,    setAdding]    = useState(new Set())
  const listScrollRef = useRef(null)

  useEffect(() => {
    if (!window.electron) return
    window.electron.library.getTracks().then(t => setAllTracks(t || []))
  }, [])

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    return q ? allTracks.filter(t => (t.title + t.artist).toLowerCase().includes(q)) : allTracks
  }, [allTracks, search])

  async function handleAdd(track) {
    if (!window.electron || added.has(track.id)) return
    setAdding(prev => new Set(prev).add(track.id))
    await window.electron.playlists.addTrack(playlistId, track.id)
    setAdding(prev => { const s = new Set(prev); s.delete(track.id); return s })
    setAdded(prev => new Set(prev).add(track.id))
    onAdded()
  }

  async function handleAddAll() {
    if (!window.electron) return
    const toAdd = filtered.filter(t => !added.has(t.id))
    for (const t of toAdd) {
      setAdding(prev => new Set(prev).add(t.id))
      await window.electron.playlists.addTrack(playlistId, t.id)
      setAdding(prev => { const s = new Set(prev); s.delete(t.id); return s })
      setAdded(prev => new Set(prev).add(t.id))
    }
    onAdded()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-surface-800 border border-white/10 rounded-2xl w-[520px] max-h-[70vh] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 pt-5 pb-3 shrink-0">
          <h2 className="text-base font-semibold text-white">Adicionar Faixas</h2>
          <div className="flex items-center gap-2">
            {filtered.some(t => !added.has(t.id)) && (
              <button onClick={handleAddAll} className="btn-ghost text-xs px-3 py-1.5 text-brand-400 hover:text-brand-300">
                + Adicionar todas visíveis
              </button>
            )}
            <button onClick={onClose} className="btn-ghost p-1 text-white/40"><X size={16} /></button>
          </div>
        </div>
        <div className="px-5 pb-3 shrink-0">
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
            <input
              autoFocus
              type="text"
              placeholder="Buscar na biblioteca..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="input-base w-full pl-8 text-sm"
            />
          </div>
        </div>
        <div ref={listScrollRef} className="overflow-y-auto flex-1 px-5 pb-5">
          {filtered.length === 0 && (
            <p className="text-center text-white/20 text-sm py-8">Nenhuma faixa encontrada</p>
          )}
          <VirtualRows
            items={filtered}
            rowHeight={ADD_ROW_SLOT}
            scrollRef={listScrollRef}
            renderRow={t => {
            const isAdded   = added.has(t.id)
            const isAdding  = adding.has(t.id)
            return (
              // Fixed slot: 53px row (py-2 + 36px + border) + 4px gap — must equal ADD_ROW_SLOT
              <div key={t.id} className="pb-1" style={{ height: ADD_ROW_SLOT }}>
              <div className="flex items-center gap-3 py-2 h-full border-b border-white/5">
                <div className="w-9 h-9 rounded overflow-hidden bg-surface-600 shrink-0">
                  {t.cover_path
                    ? <img src={listCoverSrc(t)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                    : <div className="w-full h-full flex items-center justify-center text-white/20">♪</div>
                  }
                </div>
                <div className="flex-1 overflow-hidden">
                  <p className="text-sm text-white truncate">{t.title}</p>
                  <p className="text-xs text-white/40 truncate">{t.artist}</p>
                </div>
                {/* Checkmark badge if already in playlist */}
                {isAdded ? (
                  <span className="flex items-center gap-1 text-xs text-green-400 shrink-0">
                    <Check size={13} /> Na playlist
                  </span>
                ) : (
                  <button
                    onClick={() => handleAdd(t)}
                    disabled={isAdding}
                    className="btn-ghost p-1.5 text-brand-400 hover:text-brand-300 disabled:opacity-40"
                  >
                    {isAdding ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                  </button>
                )}
              </div>
              </div>
            )
            }}
          />
        </div>
      </div>
    </div>
  )
}

// Score a YouTube result vs a track
function scoreYt(ytResult, track) {
  // Unicode-aware word similarity — keeps Japanese/accented chars intact
  function wordSim(a, b) {
    // Normalize: lowercase, remove punctuation but keep unicode letters/numbers
    a = (a || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim()
    b = (b || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim()
    if (!a || !b) return 0
    if (a === b) return 1
    // Exact substring match is a strong signal
    if (b.includes(a) || a.includes(b)) return 0.85
    const aWords = new Set(a.split(/\s+/).filter(Boolean))
    const bWords = b.split(/\s+/).filter(Boolean)
    if (!aWords.size || !bWords.length) return 0
    const overlap = bWords.filter(w => aWords.has(w)).length
    // Jaccard-style: shared / union
    return overlap / Math.max(aWords.size, bWords.length)
  }

  const nameSim = wordSim(track.title, ytResult.title)

  const UNKNOWN = new Set(['desconhecido', 'unknown', 'desconocido', ''])
  const artistClean = (track.artist || '').toLowerCase().trim()
  const artistSim = UNKNOWN.has(artistClean) ? 0.5 : wordSim(track.artist, ytResult.title)

  // Duration score — weighted 40% (main tiebreaker when titles are similar)
  let durScore = 0.5
  if (track.duration && ytResult.duration) {
    const diff = Math.abs(track.duration - ytResult.duration)
    durScore = diff <= 3 ? 1 : diff <= 8 ? 0.9 : diff <= 20 ? 0.6 : diff <= 45 ? 0.25 : diff <= 90 ? 0.05 : 0
  }

  const ytLower = (ytResult.title || '').toLowerCase()
  const titleLower = (track.title || '').toLowerCase()
  let penalty = 0
  if (!titleLower.includes('cover') && ytLower.includes('cover'))     penalty += 0.35
  if (!titleLower.includes('nightcore') && ytLower.includes('nightcore')) penalty += 0.6
  if (!titleLower.includes('karaoke') && ytLower.includes('karaoke'))   penalty += 0.6
  if (!titleLower.includes('remix') && ytLower.includes('remix'))      penalty += 0.2

  return Math.max(0, nameSim * 0.45 + artistSim * 0.15 + durScore * 0.4 - penalty)
}

const UNKNOWN_ARTISTS = new Set(['desconhecido', 'unknown', 'desconocido', ''])

function formatClock(secs) {
  if (!secs) return '--:--'
  return `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`
}

// Up to 3 YouTube candidates for a track, best first. Tries "artist - title", "title artist",
// then "title" until a query returns results.
async function searchYoutubeCandidates(track) {
  const clean = q => (q || '').replace(/[<>"|?*]/g, ' ').replace(/\s{2,}/g, ' ').trim()
  const artist = UNKNOWN_ARTISTS.has((track.artist || '').toLowerCase().trim()) ? '' : (track.artist || '').trim()
  const queries = artist
    ? [clean(`${artist} - ${track.title}`), clean(`${track.title} ${artist}`), clean(track.title)]
    : [clean(track.title)]
  for (const q of queries) {
    if (!q) continue
    const res = await window.electron.ytSearch.search(q)
    if (res?.error) throw new Error(res.error)
    if (res?.results?.length) {
      return res.results
        .map(r => ({ ...r, url: canonicalUrl(r.url), score: scoreYt(r, track) }))
        .filter(r => youtubeVideoId(r.url))
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
    }
  }
  return []
}

// Marks "Link personalizado" as the choice for a track (the url itself lives in `customs`)
const CUSTOM = '__custom__'

// "Verificar links": lists tracks without a (valid) link and, with the user's OK, searches
// YouTube and lets them pick the right video for each one. Only chosen links are saved.
function LinkCheckModal({ tracks, onClose, onSaved }) {
  // Snapshot when opened, so the list doesn't jump while saving
  const [problems] = useState(() => tracks
    .map(t => ({ track: t, problem: linkProblem(t.yt_url) }))
    .filter(p => p.problem))
  const [searches,  setSearches]  = useState({})   // trackId → { status: 'searching'|'done'|'error', options, error }
  const [choices,   setChoices]   = useState({})   // trackId → url | CUSTOM | null (null = "nenhuma destas")
  const [customs,   setCustoms]   = useState({})   // trackId → link typed in "Link personalizado"
  const [running,   setRunning]   = useState(false)
  const [saving,    setSaving]    = useState(false)
  const [savedCount, setSavedCount] = useState(null)
  const stopRef = useRef(false)

  const searchedCount = Object.values(searches).filter(s => s.status === 'done' || s.status === 'error').length
  // Resolved picks: a listed option's url, or the custom link (canonical) when it is a valid YouTube video
  const chosen = Object.entries(choices)
    .map(([id, c]) => [id, c === CUSTOM ? (youtubeVideoId(customs[id]) ? canonicalUrl(customs[id]) : '') : c])
    .filter(([, url]) => url)
  const resolvedChoice = id => chosen.find(([cid]) => cid === id)?.[1] || ''

  async function searchOne(track) {
    setSearches(prev => ({ ...prev, [track.id]: { status: 'searching' } }))
    try {
      const options = await searchYoutubeCandidates(track)
      setSearches(prev => ({ ...prev, [track.id]: { status: 'done', options } }))
    } catch (e) {
      setSearches(prev => ({ ...prev, [track.id]: { status: 'error', error: e.message } }))
    }
  }

  async function searchAll() {
    stopRef.current = false
    setRunning(true)
    for (const { track } of problems) {
      if (stopRef.current) break
      if (searches[track.id]?.status === 'done') continue
      await searchOne(track)
    }
    setRunning(false)
  }

  async function save() {
    if (!window.electron || !chosen.length) return
    setSaving(true)
    const updated = []
    for (const [trackId, url] of chosen) {
      const ok = await window.electron.library.updateTrack({ id: trackId, yt_url: url })
      if (ok) updated.push({ id: trackId, yt_url: url })
    }
    setSaving(false)
    setSavedCount(updated.length)
    onSaved?.(updated)
  }

  const problemLabel = { missing: 'sem link', invalid: 'link inválido' }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-surface-800 border border-white/10 rounded-2xl w-[640px] max-h-[85vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-3 shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Link2 size={15} className="text-brand-400" /> Verificar links
            </h2>
            <p className="text-xs text-white/35 mt-0.5">
              {problems.length === 0
                ? `Todas as ${tracks.length} faixas têm link.`
                : `${problems.length} de ${tracks.length} faixa${tracks.length !== 1 ? 's' : ''} sem link válido.`}
            </p>
          </div>
          <button onClick={onClose} className="btn-ghost p-1 text-white/40"><X size={16} /></button>
        </div>

        {problems.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <CheckCircle2 size={28} className="text-green-400" />
            <p className="text-sm text-white/70">Tudo certo — nenhuma faixa precisa de link.</p>
          </div>
        ) : (
          <>
            {/* Permission / progress */}
            <div className="px-5 pb-3 shrink-0">
              <div className="rounded-xl border border-white/8 bg-surface-900/60 px-4 py-3 text-xs text-white/55 leading-relaxed">
                {searchedCount === 0 && !running
                  ? <>Se já tiver o link certo, cole no campo da faixa. Ou posso pesquisar cada uma no YouTube e mostrar até 3 vídeos possíveis para você escolher o certo.
                      É feita uma busca por faixa, o que pode levar alguns segundos cada. Nada é salvo sem a sua escolha.</>
                  : running
                    ? <span className="flex items-center gap-2"><Loader2 size={12} className="animate-spin text-brand-400" />
                        Pesquisando no YouTube… {searchedCount} / {problems.length}</span>
                    : <>Pesquisa concluída para {searchedCount} de {problems.length}. Escolha o vídeo correto de cada faixa
                        (ou "nenhuma destas") e salve. Use <ExternalLink size={10} className="inline" /> para conferir no navegador.</>}
              </div>
            </div>

            {/* Track list */}
            <div className="overflow-y-auto flex-1 px-5 pb-3 flex flex-col gap-2">
              {problems.map(({ track, problem }) => {
                const s = searches[track.id]
                const choice = choices[track.id]
                return (
                  <div key={track.id} className="rounded-xl border border-white/6 bg-surface-900/40 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-white truncate">{track.title}</p>
                        <p className="text-xs text-white/40 truncate">
                          {track.artist} · {formatClock(track.duration)}
                          {problem === 'invalid' && <span className="ml-1 text-white/25 truncate">· {track.yt_url}</span>}
                        </p>
                      </div>
                      <span className={`shrink-0 text-[10px] px-2 py-0.5 rounded-full border
                        ${problem === 'invalid' ? 'text-red-300 border-red-400/30 bg-red-500/10' : 'text-amber-300 border-amber-400/30 bg-amber-500/10'}`}>
                        {problemLabel[problem]}
                      </span>
                      {resolvedChoice(track.id) && <span className="shrink-0 text-[10px] text-green-400 flex items-center gap-1"><Check size={11} /> escolhido</span>}
                      {!s && !running && (
                        <button onClick={() => searchOne(track)} className="btn-ghost text-xs px-2 py-1 text-brand-400 shrink-0">
                          <Search size={11} className="inline mr-1" />Buscar
                        </button>
                      )}
                      {s?.status === 'searching' && <Loader2 size={13} className="animate-spin text-brand-400 shrink-0" />}
                    </div>

                    {s?.status === 'error' && (
                      <p className="text-xs text-red-400 mt-2">Busca falhou: {s.error}</p>
                    )}
                    {s?.status === 'done' && s.options.length === 0 && (
                      <p className="text-xs text-white/35 mt-2">Nenhum vídeo encontrado no YouTube.</p>
                    )}
                    <div className="mt-2 flex flex-col gap-1">
                        {s?.status === 'done' && s.options.map((opt, i) => {
                          const selected = choice === opt.url
                          const diff = track.duration && opt.duration ? Math.round(opt.duration - track.duration) : null
                          return (
                            <label key={opt.url}
                              className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 cursor-pointer border transition-colors
                                ${selected ? 'border-brand-400/40 bg-brand-600/15' : 'border-transparent hover:bg-white/4'}`}>
                              <input type="radio" name={`yt-${track.id}`} checked={selected}
                                onChange={() => setChoices(prev => ({ ...prev, [track.id]: opt.url }))}
                                className="accent-amber-500 shrink-0" />
                              {opt.thumbnail
                                ? <img src={opt.thumbnail} alt="" loading="lazy" className="w-16 h-9 rounded object-cover shrink-0" />
                                : <div className="w-16 h-9 rounded bg-surface-600 shrink-0" />}
                              <div className="flex-1 min-w-0">
                                <p className="text-xs text-white/85 truncate">{opt.title}</p>
                                <p className="text-[11px] text-white/35 truncate">
                                  {opt.channel} · {formatClock(opt.duration)}
                                  {diff !== null && (
                                    <span className={Math.abs(diff) <= 5 ? 'text-green-400/70' : Math.abs(diff) <= 20 ? 'text-amber-400/70' : 'text-red-400/70'}>
                                      {' '}({diff > 0 ? '+' : ''}{diff}s)
                                    </span>
                                  )}
                                </p>
                              </div>
                              {i === 0 && opt.score >= 0.6 && (
                                <span className="shrink-0 text-[10px] text-brand-300 border border-brand-400/30 rounded-full px-1.5">mais provável</span>
                              )}
                              <button type="button" title="Abrir no YouTube"
                                onClick={e => { e.preventDefault(); window.electron?.app?.openYoutube?.(opt.url) }}
                                className="btn-ghost p-1 text-white/30 hover:text-white shrink-0">
                                <ExternalLink size={12} />
                              </button>
                            </label>
                          )
                        })}

                        {/* Custom link — for when the user already has the right video and it isn't listed */}
                        {(() => {
                          const text = customs[track.id] || ''
                          const selected = choice === CUSTOM
                          const valid = Boolean(youtubeVideoId(text))
                          return (
                            <div className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 border transition-colors
                              ${selected ? (valid ? 'border-brand-400/40 bg-brand-600/15' : 'border-red-400/30 bg-red-500/5') : 'border-transparent'}`}>
                              <input type="radio" name={`yt-${track.id}`} checked={selected}
                                onChange={() => setChoices(prev => ({ ...prev, [track.id]: CUSTOM }))}
                                aria-label="Usar link personalizado"
                                className="accent-amber-500 shrink-0" />
                              <input
                                type="text"
                                value={text}
                                onChange={e => {
                                  const v = e.target.value
                                  setCustoms(prev => ({ ...prev, [track.id]: v }))
                                  setChoices(prev => ({ ...prev, [track.id]: v.trim() ? CUSTOM : (prev[track.id] === CUSTOM ? undefined : prev[track.id]) }))
                                }}
                                onFocus={() => text.trim() && setChoices(prev => ({ ...prev, [track.id]: CUSTOM }))}
                                placeholder="Colar link do YouTube..."
                                className="input-base flex-1 min-w-0 text-xs py-1.5"
                              />
                              {text.trim() && (valid
                                ? <span className="shrink-0 text-[10px] text-green-400 flex items-center gap-1"><Check size={11} /> link válido</span>
                                : <span className="shrink-0 text-[10px] text-red-400">não é um vídeo do YouTube</span>)}
                              {valid && (
                                <button type="button" title="Abrir no YouTube"
                                  onClick={() => window.electron?.app?.openYoutube?.(text)}
                                  className="btn-ghost p-1 text-white/30 hover:text-white shrink-0">
                                  <ExternalLink size={12} />
                                </button>
                              )}
                            </div>
                          )
                        })()}

                        {(s?.status === 'done' && s.options.length > 0 || choice !== undefined) && (
                          <label className={`flex items-center gap-2.5 rounded-lg px-2 py-1 cursor-pointer text-xs
                            ${choice === null ? 'text-white/70' : 'text-white/35 hover:text-white/60'}`}>
                            <input type="radio" name={`yt-${track.id}`} checked={choice === null}
                              onChange={() => setChoices(prev => ({ ...prev, [track.id]: null }))}
                              className="accent-amber-500" />
                            Nenhuma destas
                          </label>
                        )}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Footer */}
            <div className="flex items-center gap-2 px-5 py-4 border-t border-white/6 shrink-0">
              {savedCount !== null
                ? <span className="text-xs text-green-400 flex items-center gap-1.5 flex-1"><CheckCircle2 size={13} /> {savedCount} link{savedCount !== 1 ? 's' : ''} salvo{savedCount !== 1 ? 's' : ''}</span>
                : <span className="text-xs text-white/35 flex-1">{chosen.length} escolhido{chosen.length !== 1 ? 's' : ''}</span>}
              {running ? (
                <button onClick={() => { stopRef.current = true }} className="btn-ghost text-xs px-3 py-2">Parar</button>
              ) : searchedCount < problems.length && (
                <button onClick={searchAll} disabled={saving} className="btn-ghost text-xs px-3 py-2 text-brand-400 flex items-center gap-1.5">
                  <Search size={12} /> {searchedCount === 0 ? `Buscar no YouTube (${problems.length})` : 'Buscar o restante'}
                </button>
              )}
              <button onClick={save} disabled={!chosen.length || saving || running}
                className="btn-primary text-xs px-4 py-2 flex items-center gap-1.5 disabled:opacity-40">
                {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                Salvar {chosen.length || ''} link{chosen.length !== 1 ? 's' : ''}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function DownloadMissingModal({ tracks, onClose, onLinked }) {
  const [outputDir,  setOutputDir]  = useState('')
  const [audioFmt,   setAudioFmt]   = useState('mp3')
  const [statuses,   setStatuses]   = useState({})  // trackId → status string
  const [percents,   setPercents]   = useState({})  // trackId → 0-100
  const [errors,     setErrors]     = useState({})  // trackId → error message string
  const [expanded,   setExpanded]   = useState({})  // trackId → bool (show full error)
  const [running,    setRunning]    = useState(false)
  const unsubRef   = useRef(null)
  const jobToTrack = useRef({}) // downloadJobId → trackId

  useEffect(() => {
    if (window.electron) {
      window.electron.settings.get('downloadPath').then(p => { if (p) setOutputDir(p) })
    }
    unsubRef.current = window.electron?.downloader.onProgress(data => {
      const trackId = data.trackId || jobToTrack.current[data.id]
      if (!trackId) return
      if (data.status === 'done') {
        setStatuses(prev => ({ ...prev, [trackId]: 'done' }))
        onLinked?.(trackId)
      } else if (data.status === 'error') {
        setStatuses(prev => ({ ...prev, [trackId]: 'error' }))
        setErrors(prev => ({ ...prev, [trackId]: data.error || 'Erro desconhecido' }))
      } else {
        setStatuses(prev => ({ ...prev, [trackId]: 'downloading' }))
        if (data.percent != null) setPercents(prev => ({ ...prev, [trackId]: data.percent }))
      }
    })
    return () => unsubRef.current?.()
  }, [])

  async function chooseDir() {
    if (!window.electron) return
    const d = await window.electron.dialog.openFolder()
    if (d) { setOutputDir(d); window.electron.settings.set('downloadPath', d) }
  }

  function setError(trackId, msg) {
    setStatuses(prev => ({ ...prev, [trackId]: 'error' }))
    setErrors(prev => ({ ...prev, [trackId]: msg }))
  }

  // Sanitize a query string for yt-dlp (remove chars that confuse the search)
  function sanitizeQuery(q) {
    return (q || '')
      .replace(/[<>"|?*]/g, ' ')   // filesystem-unsafe chars
      .replace(/\s{2,}/g, ' ')
      .trim()
  }

  // Search YouTube with multiple query strategies, pick best scored result
  async function findYtUrl(track) {
    const artistClean = UNKNOWN_ARTISTS.has((track.artist || '').toLowerCase().trim())
      ? ''
      : (track.artist || '').trim()

    // Try queries in order: "artist - title" → "title artist" → "title only"
    const queries = artistClean
      ? [
          sanitizeQuery(`${artistClean} - ${track.title}`),
          sanitizeQuery(`${track.title} ${artistClean}`),
          sanitizeQuery(track.title),
        ]
      : [sanitizeQuery(track.title)]

    let bestResults = []
    for (const q of queries) {
      if (!q) continue
      const res = await window.electron.ytSearch.search(q)
      if (res?.results?.length) {
        bestResults = res.results
        break
      }
    }
    if (!bestResults.length) return null

    // Score all results; always fall back to first result
    const scored = bestResults
      .map(r => ({ ...r, _score: scoreYt(r, track) }))
      .sort((a, b) => b._score - a._score)

    return scored[0].url
  }

  async function downloadTrack(track) {
    if (!window.electron) return
    setStatuses(prev => ({ ...prev, [track.id]: 'searching' }))
    setErrors(prev => { const n = { ...prev }; delete n[track.id]; return n })

    let url = track.yt_url || ''

    if (!url) {
      try {
        url = await findYtUrl(track)
      } catch (e) {
        setError(track.id, `Busca falhou: ${e.message}`)
        return
      }
      if (!url) {
        setError(track.id, 'Nenhum resultado encontrado no YouTube')
        return
      }
    }

    const result = await window.electron.downloader.startForTrack({
      url,
      format:      'audio',
      audioFormat: audioFmt,
      outputDir:   outputDir || undefined,
      trackId:     track.id,
      trackTitle:  track.title,
      trackArtist: track.artist,
    })

    if (result?.id) {
      jobToTrack.current[result.id] = track.id
      setStatuses(prev => ({ ...prev, [track.id]: 'queued' }))
    } else {
      setError(track.id, result?.error || 'Falha ao iniciar download')
    }
  }

  async function downloadAll() {
    setRunning(true)
    const pending = tracks.filter(t => !statuses[t.id] || statuses[t.id] === 'error')
    for (const t of pending) {
      await downloadTrack(t)
      await new Promise(r => setTimeout(r, 600)) // rate-limit guard
    }
    setRunning(false)
  }

  const doneCount  = tracks.filter(t => statuses[t.id] === 'done').length
  const errorCount = tracks.filter(t => statuses[t.id] === 'error').length
  const allDone    = doneCount === tracks.length
  const hasPending = tracks.some(t => !statuses[t.id] || statuses[t.id] === 'error')

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-surface-800 border border-white/10 rounded-2xl w-[560px] max-h-[85vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-3 shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <DownloadCloud size={15} className="text-brand-400" />
              Baixar faixas faltantes
            </h2>
            <p className="text-xs text-white/40 mt-0.5">
              {tracks.length} sem arquivo
              {doneCount > 0 && <span className="text-green-400 ml-2">· {doneCount} baixadas</span>}
              {errorCount > 0 && <span className="text-red-400 ml-2">· {errorCount} com erro</span>}
            </p>
          </div>
          <button onClick={onClose} className="btn-ghost p-1 text-white/40"><X size={16} /></button>
        </div>

        {/* Settings row */}
        <div className="px-5 pb-3 flex items-center gap-3 shrink-0">
          <div className="flex rounded-lg overflow-hidden border border-white/10">
            {['mp3', 'flac'].map(f => (
              <button key={f} onClick={() => setAudioFmt(f)}
                className={`px-3 py-1.5 text-xs uppercase transition-colors ${audioFmt === f ? 'bg-brand-600 text-white' : 'text-white/40 hover:text-white hover:bg-white/5'}`}>
                {f}
              </button>
            ))}
          </div>
          <div className="flex-1 flex gap-1">
            <input readOnly value={outputDir} placeholder="Pasta padrão (Downloads)" onClick={chooseDir}
              className="input-base flex-1 text-xs cursor-pointer" />
            <button onClick={chooseDir} className="btn-ghost p-2"><FolderOpen size={14} /></button>
          </div>
        </div>

        {/* Summary banner */}
        {doneCount > 0 && (
          <div className="mx-5 mb-2 bg-green-500/10 border border-green-500/20 rounded-lg px-3 py-2 text-xs text-green-300 shrink-0">
            {doneCount}/{tracks.length} baixadas e vinculadas. Reabra a playlist para ver as atualizações.
          </div>
        )}

        {/* Track list */}
        <div className="flex-1 overflow-y-auto px-3 pb-3 flex flex-col gap-0.5">
          {tracks.map(t => {
            const st  = statuses[t.id]
            const pct = percents[t.id] || 0
            const err = errors[t.id]
            const isExp = expanded[t.id]
            return (
              <div key={t.id} className={`flex flex-col px-3 py-2.5 rounded-xl transition-colors ${st === 'error' ? 'bg-red-500/5 border border-red-500/10' : 'hover:bg-white/5'}`}>
                <div className="flex items-center gap-3">
                  {/* Cover placeholder */}
                  <div className="w-8 h-8 rounded bg-surface-600 shrink-0 flex items-center justify-center text-white/20 text-xs">♪</div>

                  <div className="flex-1 overflow-hidden">
                    <p className="text-sm text-white truncate">{t.title}</p>
                    <p className="text-xs text-white/40 truncate">
                      {UNKNOWN_ARTISTS.has((t.artist || '').toLowerCase().trim()) ? 'Artista desconhecido' : t.artist}
                      {t.yt_url && <span className="ml-2 text-brand-400/60">· URL salva</span>}
                      {t.duration ? <span className="ml-2 text-white/20">{Math.floor(t.duration/60)}:{String(Math.floor(t.duration%60)).padStart(2,'0')}</span> : null}
                    </p>
                    {st === 'downloading' && (
                      <div className="mt-1.5 h-1 bg-white/10 rounded-full overflow-hidden">
                        <div className="h-full bg-brand-500 rounded-full transition-all duration-300" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </div>

                  {/* Status icon / action */}
                  <div className="shrink-0 flex items-center gap-1">
                    {!st && (
                      <button onClick={() => downloadTrack(t)} className="btn-ghost p-1.5 text-brand-400 hover:text-brand-300" title="Baixar">
                        <Download size={14} />
                      </button>
                    )}
                    {(st === 'searching' || st === 'queued') && (
                      <div className="flex items-center gap-1.5">
                        <Loader2 size={13} className="animate-spin text-white/40" />
                        <span className="text-xs text-white/30">{st === 'searching' ? 'Buscando…' : 'Na fila'}</span>
                      </div>
                    )}
                    {st === 'downloading' && (
                      <div className="flex items-center gap-1.5">
                        <Loader2 size={13} className="animate-spin text-brand-400" />
                        <span className="text-xs text-brand-400">{Math.round(pct)}%</span>
                      </div>
                    )}
                    {st === 'done' && <CheckCircle2 size={15} className="text-green-400" />}
                    {st === 'error' && (
                      <button onClick={() => downloadTrack(t)} className="btn-ghost p-1 text-red-400 hover:text-red-300" title="Tentar novamente">
                        <AlertCircle size={15} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Error message */}
                {st === 'error' && err && (
                  <div className="mt-1.5 ml-11">
                    <p
                      className={`text-xs text-red-300/80 cursor-pointer ${isExp ? '' : 'truncate'}`}
                      onClick={() => setExpanded(prev => ({ ...prev, [t.id]: !isExp }))}
                      title={isExp ? 'Clique para recolher' : 'Clique para ver completo'}
                    >
                      {err}
                    </p>
                    {!isExp && err.length > 70 && (
                      <button className="text-xs text-red-400/60 hover:text-red-400 mt-0.5" onClick={() => setExpanded(prev => ({ ...prev, [t.id]: true }))}>
                        Ver mais ↓
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-white/5 flex justify-between items-center shrink-0">
          <button onClick={onClose} className="btn-ghost text-sm px-4 py-2">Fechar</button>
          {hasPending && !allDone && (
            <button
              onClick={downloadAll}
              disabled={running}
              className="btn-primary text-sm px-4 py-2 flex items-center gap-2 disabled:opacity-40"
            >
              {running
                ? <><Loader2 size={14} className="animate-spin" /> Baixando…</>
                : <><DownloadCloud size={14} /> {errorCount > 0 ? `Tentar novamente (${errorCount} erro${errorCount > 1 ? 's' : ''}) + pendentes` : 'Baixar todas'}</>
              }
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function formatTotalDuration(secs) {
  if (!secs) return ''
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  const s = Math.floor(secs % 60)
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${s}s`
  return `${s}s`
}

function shuffleArray(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function GroupFolder({ group, groupTracks, expanded, onToggle, onPlayGroup, onPlay, currentTrack, isPlaying, onReorderGroup }) {
  const hasActive = groupTracks.some(t => t.id === currentTrack?.id)
  const [dragId, setDragId] = useState(null)
  const [overId, setOverId] = useState(null)

  function handleDragStart(e, trackId) {
    setDragId(trackId)
    e.dataTransfer.effectAllowed = 'move'
  }
  function handleDragOver(e, trackId) {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setOverId(trackId)
  }
  function handleDrop(e, targetId) {
    e.preventDefault()
    if (!dragId || dragId === targetId) { setDragId(null); setOverId(null); return }
    const ids  = groupTracks.map(t => t.id)
    const from = ids.indexOf(dragId)
    const to   = ids.indexOf(targetId)
    if (from === -1 || to === -1) { setDragId(null); setOverId(null); return }
    const next = [...ids]
    next.splice(from, 1)
    next.splice(to, 0, dragId)
    onReorderGroup?.(group.id, next)
    setDragId(null)
    setOverId(null)
  }
  function handleDragEnd() { setDragId(null); setOverId(null) }

  return (
    <div className="relative">
      {/* Colored left stripe */}
      <div className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full" style={{ backgroundColor: group.color }} />

      {/* Folder header */}
      <div
        onClick={onToggle}
        className={`flex items-center gap-3 pl-4 pr-3 py-2.5 rounded-lg cursor-pointer transition-colors group
          ${hasActive ? 'bg-brand-600/25 border border-brand-400/20 shadow-sm shadow-black/15' : 'playlist-track-row'}`}
      >
        <div className="w-5 shrink-0 flex items-center justify-center">
          {expanded
            ? <FolderOpen size={15} style={{ color: group.color }} />
            : <Folder    size={15} style={{ color: group.color }} />
          }
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium truncate" style={{ color: group.color }}>{group.name}</p>
          <p className="text-xs text-white/30">{groupTracks.length} faixa{groupTracks.length !== 1 ? 's' : ''}</p>
        </div>
        <button
          onClick={e => { e.stopPropagation(); onPlayGroup() }}
          className="opacity-0 group-hover:opacity-100 btn-ghost p-1 text-white/50 hover:text-white transition-all shrink-0"
          title="Reproduzir grupo"
        >
          <Play size={12} fill="currentColor" />
        </button>
        <ChevronDown
          size={14}
          className={`text-white/30 transition-transform duration-200 shrink-0 ${expanded ? 'rotate-180' : ''}`}
        />
      </div>

      {/* Expanded tracks */}
      {expanded && (
        <div className="ml-4 mt-0.5 mb-1 flex flex-col gap-0.5 border-l-2 pl-3"
          style={{ borderColor: group.color + '30' }}
        >
          {groupTracks.map((track, i) => {
            const active     = currentTrack?.id === track.id
            const isDragging = dragId === track.id
            const isOver     = overId === track.id && dragId !== track.id
            return (
              <div
                key={track.id}
                draggable
                onDragStart={e => handleDragStart(e, track.id)}
                onDragOver={e => handleDragOver(e, track.id)}
                onDrop={e => handleDrop(e, track.id)}
                onDragEnd={handleDragEnd}
                onDoubleClick={() => onPlay(track)}
                className={`flex items-center gap-2.5 px-2 py-2 rounded-lg cursor-pointer transition-colors group border
                  ${active ? 'bg-brand-600/25 border-brand-400/20 shadow-sm shadow-black/15' : 'playlist-track-row'}
                  ${isDragging ? 'opacity-40' : ''}
                  ${isOver ? 'border-brand-400/50 bg-brand-600/10' : ''}`}
              >
                <GripVertical size={12} className="text-white/20 shrink-0 cursor-grab active:cursor-grabbing" />
                <span className="text-xs text-white/20 w-4 text-center shrink-0 group-hover:hidden">
                  {active && isPlaying ? '' : i + 1}
                </span>
                <button
                  onClick={e => { e.stopPropagation(); onPlay(track) }}
                  className={`w-4 shrink-0 hidden group-hover:flex items-center justify-center text-brand-400 ${active ? '!flex' : ''}`}
                >
                  {active && isPlaying
                    ? <span className="text-brand-400 text-xs">▮▮</span>
                    : <Play size={11} fill="currentColor" />
                  }
                </button>
                <div className="w-8 h-8 rounded overflow-hidden bg-surface-600 shrink-0">
                  {track.cover_path
                    ? <img src={listCoverSrc(track)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                    : <div className="w-full h-full flex items-center justify-center text-white/20 text-xs">♪</div>
                  }
                </div>
                <div className="flex-1 overflow-hidden">
                  <p className={`text-sm font-medium truncate ${active ? 'text-brand-300' : 'text-white'}`}>{track.title}</p>
                  <p className="text-xs text-white/40 truncate">{track.artist}</p>
                </div>
                {track.gain != null && track.gain !== 0 && (
                  <span className="text-xs text-brand-400/60 shrink-0">{track.gain > 0 ? '+' : ''}{track.gain}dB</span>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function IconBtn({ onClick, title, active, amber, disabled, children }) {
  return (
    <button
      onClick={onClick}
      title={title}
      disabled={disabled}
      className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all disabled:opacity-35
        ${amber  ? 'text-amber-400 bg-amber-500/10 hover:bg-amber-500/20'
        : active ? 'text-brand-400 bg-brand-600/15 hover:bg-brand-600/25'
                 : 'text-white/35 hover:text-white/70 hover:bg-white/6'}`}
    >
      {children}
    </button>
  )
}

export default function PlaylistDetailPage({ playlist, onBack }) {
  const [tracks,         setTracks]         = useState([])
  const [search,         setSearch]         = useState('')
  const [showEqualize,   setShowEqualize]   = useState(false)
  const [showAdd,        setShowAdd]        = useState(false)
  const [editingCover,   setEditingCover]   = useState(false)
  const [coverInput,     setCoverInput]     = useState(playlist.cover_url || '')
  const [maestroTrack,   setMaestroTrack]   = useState(null)
  const [exporting,      setExporting]      = useState(false)
  const [exportToast,    setExportToast]    = useState(null)
  const [copyingLink,    setCopyingLink]    = useState(false)
  const { user } = useAuth() || {}
  const [showYoutubeExport, setShowYoutubeExport] = useState(false)
  const [showMissing,    setShowMissing]    = useState(false)
  const [showLinkCheck,  setShowLinkCheck]  = useState(false)
  // Groups state
  const [groups,         setGroups]         = useState([])
  const [groupsEnabled,  setGroupsEnabled]  = useState(playlist.groups_enabled || false)
  const [showGroupPanel, setShowGroupPanel] = useState(false)
  const [newGroupName,   setNewGroupName]   = useState('')
  const [assigningTrack, setAssigningTrack] = useState(null)
  const [dropdownPos,    setDropdownPos]    = useState(null)
  const [expandedGroups, setExpandedGroups] = useState(new Set())
  const { playTrack, playNext, shuffle, setShuffle, setGroupShuffle, currentTrack, isPlaying, setQueue, queue,
          setGroupsEnabled: setPlayerGroupsEnabled, updateQueuedTrack } = usePlayer()
  const listScrollRef = useRef(null)

  useEffect(() => { loadTracks() }, [playlist.id])
  useEffect(() => { loadGroups() }, [playlist.id])
  // New cover thumbnails were generated in the background — reload to use them
  useEffect(() => window.electron?.library?.onThumbsUpdated?.(() => loadTracks()), [playlist.id])
  // Sync player groups setting whenever we enter this playlist page
  useEffect(() => {
    setPlayerGroupsEnabled(playlist.groups_enabled || false)
  }, [playlist.id])

  // Close group assignment dropdown on outside click
  useEffect(() => {
    if (!assigningTrack) return
    function onDown() { setAssigningTrack(null); setDropdownPos(null) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [assigningTrack])

  async function loadTracks() {
    if (!window.electron) return
    const t = await window.electron.playlists.getTracks(playlist.id)
    setTracks(t || [])
  }

  async function loadGroups() {
    if (!window.electron) return
    const g = await window.electron.playlists.getGroups(playlist.id)
    setGroups(g || [])
  }

  async function handleRemove(trackId) {
    if (!window.electron) return
    await window.electron.playlists.removeTrack(playlist.id, trackId)
    setTracks(prev => prev.filter(t => t.id !== trackId))
  }

  // Build queue with groups in order; shuffleGroups=true randomises group order and sprinkles ungrouped tracks.
  // firstGroupId (shuffle only): that group plays first, the rest stays random.
  function buildGroupedQueue(shuffleGroups = false, firstGroupId = null) {
    const grouped = {}
    groups.forEach(g => { grouped[g.id] = [] })
    tracks.forEach(t => { if (t.group_id && grouped[t.group_id]) grouped[t.group_id].push(t) })
    Object.values(grouped).forEach(arr => arr.sort((a, b) => (a.group_position ?? 0) - (b.group_position ?? 0)))

    let segments = groups
      .filter(g => grouped[g.id]?.length > 0)
      .map(g => grouped[g.id])
    const ungrouped = tracks.filter(t => !t.group_id)

    if (shuffleGroups) {
      segments = shuffleArray(segments)
      if (firstGroupId != null) {
        const i = segments.findIndex(seg => seg[0]?.group_id === firstGroupId)
        if (i > 0) segments.unshift(...segments.splice(i, 1))
      }
      const pool = shuffleArray(ungrouped)
      const result = []
      segments.forEach((seg, i) => {
        result.push(...seg)
        // Distribute ungrouped tracks roughly evenly between groups
        if (i < segments.length - 1) {
          const slots = segments.length - 1
          const start = Math.round((i / slots) * pool.length)
          const end   = Math.round(((i + 1) / slots) * pool.length)
          result.push(...pool.slice(start, end))
        }
      })
      // Any remaining ungrouped at the end
      const placed = Math.round(((segments.length - 1) / Math.max(segments.length - 1, 1)) * pool.length)
      result.push(...pool.slice(placed))
      return result
    }

    const result = []
    segments.forEach(seg => result.push(...seg))
    result.push(...ungrouped)
    return result
  }

  function handlePlay(track) {
    setPlayerGroupsEnabled(groupsEnabled)
    if (groupsEnabled && groups.length > 0) {
      const q = buildGroupedQueue(false)
      setShuffle(false)
      playTrack(track, q)
    } else {
      playTrack(track, tracks)
    }
  }
  function handlePlayAll() {
    if (!tracks.length) return
    setPlayerGroupsEnabled(groupsEnabled)
    if (groupsEnabled && groups.length > 0) {
      const q = buildGroupedQueue(false)
      if (!q.length) return
      setShuffle(false)
      playTrack(q[0], q)
    } else {
      playTrack(tracks[0], tracks)
    }
  }
  function handleShuffle() {
    if (!tracks.length) return
    setPlayerGroupsEnabled(groupsEnabled)
    if (groupsEnabled && groups.length > 0) {
      const q = buildGroupedQueue(true)
      if (!q.length) return
      setShuffle(false) // queue is already shuffled at group level
      playTrack(q[0], q)
      setGroupShuffle(true)
    } else {
      setShuffle(true)
      playTrack(tracks[Math.floor(Math.random() * tracks.length)], tracks)
    }
  }
  // In shuffle mode: this group first, then the other groups (and loose tracks) shuffled
  function handlePlayGroup(group) {
    setPlayerGroupsEnabled(groupsEnabled)
    const shuffled = shuffle
    const q = buildGroupedQueue(shuffled, group.id)
    const first = q.find(t => t.group_id === group.id)   // segments are sorted by group_position
    if (!first) return
    setShuffle(false)
    playTrack(first, q)
    if (shuffled) setGroupShuffle(true)
  }
  function toggleGroupExpand(groupId) {
    setExpandedGroups(prev => {
      const next = new Set(prev)
      if (next.has(groupId)) next.delete(groupId)
      else next.add(groupId)
      return next
    })
  }

  async function handleToggleGroups() {
    if (!window.electron) return
    const updated = await window.electron.playlists.toggleGroups(playlist.id)
    const newEnabled = updated?.groups_enabled || false
    playlist.groups_enabled = newEnabled
    setGroupsEnabled(newEnabled)
    setPlayerGroupsEnabled(newEnabled)
  }

  async function handleCreateGroup() {
    if (!window.electron || !newGroupName.trim()) return
    const g = await window.electron.playlists.createGroup(playlist.id, newGroupName.trim())
    setGroups(prev => [...prev, g])
    setNewGroupName('')
  }

  async function handleDeleteGroup(groupId) {
    if (!window.electron) return
    await window.electron.playlists.deleteGroup(groupId)
    setGroups(prev => prev.filter(g => g.id !== groupId))
    setTracks(prev => prev.map(t => t.group_id === groupId ? { ...t, group_id: null, group_position: 0 } : t))
  }

  // Groups off: drag the rows to change the order of the playlist itself
  const { drag, startDrag, rowStyle } = useDragReorder({
    scrollRef: listScrollRef, items: tracks, rowHeight: FLAT_ROW_SLOT,
    onMove: (from, to) => {
      const next = moveItem(tracks, from, to).map((t, position) => ({ ...t, position }))
      setTracks(next)
      window.electron?.playlists.reorder(playlist.id, next.map(t => t.id))
    },
  })

  async function handleReorderGroup(groupId, orderedTrackIds) {
    if (!window.electron) return
    await window.electron.playlists.reorderGroup(playlist.id, groupId, orderedTrackIds)
    setTracks(prev => {
      const next = [...prev]
      orderedTrackIds.forEach((trackId, i) => {
        const idx = next.findIndex(t => t.id === trackId)
        if (idx !== -1) next[idx] = { ...next[idx], group_position: i }
      })
      return next
    })
  }

  async function handleSetTrackGroup(trackId, groupId) {
    if (!window.electron) return
    await window.electron.playlists.setTrackGroup(playlist.id, trackId, groupId)
    let updatedTracks
    if (!groupId) {
      updatedTracks = tracks.map(t => t.id === trackId ? { ...t, group_id: null, group_position: 0 } : t)
    } else {
      const maxPos = tracks.filter(t => t.group_id === groupId).reduce((m, t) => Math.max(m, t.group_position ?? -1), -1)
      updatedTracks = tracks.map(t => t.id === trackId ? { ...t, group_id: groupId, group_position: maxPos + 1 } : t)
    }
    setTracks(updatedTracks)
    // Sync to player queue if this playlist is currently loaded
    if (queue.some(qt => qt.id === trackId)) {
      const upd = updatedTracks.find(t => t.id === trackId)
      setQueue(queue.map(qt => qt.id === trackId ? upd : qt))
    }
    setAssigningTrack(null)
    setDropdownPos(null)
  }

  // Open group assignment dropdown using fixed positioning so it's never clipped
  function openGroupDropdown(e, trackId) {
    e.preventDefault()
    e.stopPropagation()
    if (assigningTrack === trackId) {
      setAssigningTrack(null)
      setDropdownPos(null)
      return
    }
    const btn  = e.currentTarget
    const rect = btn.getBoundingClientRect()
    // Estimate dropdown height: each group row ~34px + optional remove row + padding
    const hasRemove     = !!(tracks.find(t => t.id === trackId)?.group_id)
    const estimatedH    = groups.length * 34 + (hasRemove ? 44 : 0) + 16
    const spaceBelow    = window.innerHeight - rect.bottom - 8
    const top = spaceBelow >= estimatedH
      ? rect.bottom + 4                          // open below button
      : Math.max(8, rect.top - estimatedH - 4)  // flip above if not enough space
    const right = window.innerWidth - rect.right

    setAssigningTrack(trackId)
    setDropdownPos({ top, right })
  }

  function flashToast(msg, ms = 4000) {
    setExportToast(msg)
    setTimeout(() => setExportToast(null), ms)
  }

  // Link for the Discord bot (/nianplay, /group). The bot reads the playlist from the cloud, so
  // it only works after the playlist was sent ("Enviar para nuvem") — checked before copying.
  async function handleCopyBotLink() {
    if (!user) {
      flashToast('Entre na sua conta e envie a playlist para a nuvem para gerar o link do bot.', 6000)
      return
    }
    // Cloud id = account + playlist name (same rule the upload uses)
    const id = playlistCloudId(playlist, user.uid)
    const link = `nianplay://playlist/${id}`
    setCopyingLink(true)
    try {
      const snap = await getDoc(doc(db, 'communityPlaylists', id))
      if (!snap.exists()) {
        flashToast('Esta playlist ainda não está na nuvem. Envie primeiro (menu da conta → Enviar para nuvem) e copie de novo.', 6000)
        return
      }
      await navigator.clipboard.writeText(link)
      const cloudCount = snap.data()?.trackCount
      const outdated = typeof cloudCount === 'number' && cloudCount !== tracks.length
      flashToast(outdated
        ? `Link copiado! A versão da nuvem tem ${cloudCount} faixas e a local ${tracks.length} — envie para a nuvem para atualizar.`
        : 'Link do bot copiado! Cole no /nianplay ou /group do Discord.', outdated ? 6000 : 4000)
    } catch (e) {
      // Offline or cloud unavailable: copy anyway, but say it couldn't be verified
      await navigator.clipboard.writeText(link).catch(() => {})
      flashToast(`Link copiado, mas não deu para conferir a nuvem (${e.message}).`, 6000)
    } finally {
      setCopyingLink(false)
    }
  }

  async function handleExport() {
    if (!window.electron) return
    setExporting(true)
    const res = await window.electron.playlists.export(playlist.id)
    setExporting(false)
    if (res?.ok) {
      setExportToast(`Exportada — ${res.trackCount} faixas`)
      setTimeout(() => setExportToast(null), 3000)
    } else if (!res?.canceled) {
      setExportToast(res?.error || 'Erro ao exportar')
      setTimeout(() => setExportToast(null), 3000)
    }
  }

  async function handleCoverSave() {
    if (!window.electron) return
    await window.electron.playlists.update({ id: playlist.id, name: playlist.name, cover_url: coverInput })
    playlist.cover_url = coverInput
    setEditingCover(false)
  }

  async function handleChooseCoverFile() {
    if (!window.electron) return
    const p = await window.electron.playlists.chooseCover()
    if (p) setCoverInput(`file://${p}`)
  }

  const heroCover  = coverSrc(coverInput || playlist.cover_url)
  const currentIds = tracks.map(t => t.id)
  const missingTracks = tracks.filter(t => !t.file_path)
  const totalDuration = tracks.reduce((s, t) => s + (t.duration || 0), 0)

  return (
    <div className="h-full flex flex-col overflow-hidden">

      {/* ── Topo fixo: back + header ── */}
      <div className="shrink-0 border-b border-white/[0.04]">

        {/* Back */}
        <div className="px-5 pt-4 pb-0">
          <button onClick={onBack} className="btn-ghost px-2 py-1.5 text-white/40 hover:text-white/80 flex items-center gap-1.5 text-xs">
            <ArrowLeft size={13} /> Voltar para Playlists
          </button>
        </div>

        {/* Hero */}
        <div className="flex items-end gap-5 px-5 pt-4 pb-5">

          {/* Cover */}
          <div
            className="group relative w-32 h-32 rounded-2xl overflow-hidden bg-surface-700 shrink-0 cursor-pointer shadow-2xl shadow-black/40"
            onClick={() => setEditingCover(e => !e)}
          >
            {heroCover
              ? <img src={heroCover} alt={playlist.name} className="w-full h-full object-cover" />
              : <div className="w-full h-full flex items-center justify-center text-white/8 text-4xl">♫</div>
            }
            <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <Pencil size={16} className="text-white" />
            </div>
          </div>

          {/* Cover edit popover */}
          {editingCover && (
            <div
              className="absolute left-52 top-16 z-40 bg-surface-800 border border-white/10 rounded-2xl p-4 w-76 flex flex-col gap-2.5 shadow-2xl"
              onClick={e => e.stopPropagation()}
              style={{ width: '300px' }}
            >
              <p className="text-xs text-white/40 font-medium">Capa da playlist</p>
              <input autoFocus value={coverInput} onChange={e => setCoverInput(e.target.value)}
                className="input-base text-xs" placeholder="https://... ou file://..." />
              <div className="flex gap-2">
                <button onClick={handleChooseCoverFile} className="btn-ghost text-xs px-2.5 py-1.5 flex items-center gap-1">
                  <Search size={10} /> Arquivo
                </button>
                <button onClick={() => window.electron?.playlists.searchImageBrowser(playlist.name)}
                  className="btn-ghost text-xs px-2.5 py-1.5 flex items-center gap-1">
                  <ExternalLink size={10} /> Google
                </button>
              </div>
              <div className="flex gap-2 justify-end pt-1">
                <button onClick={() => setEditingCover(false)} className="btn-ghost text-xs px-3 py-1.5">Cancelar</button>
                <button onClick={handleCoverSave} className="btn-primary text-xs px-3 py-1.5">Salvar</button>
              </div>
            </div>
          )}

          {/* Meta + actions */}
          <div className="flex-1 min-w-0 flex flex-col gap-3">
            <div>
              <p className="text-[10px] text-white/25 uppercase tracking-[0.15em] font-semibold mb-1">Playlist</p>
              <h1 className="text-2xl font-black text-white tracking-tight truncate leading-tight">{playlist.name}</h1>
              <div className="flex items-center gap-2 mt-1 text-xs text-white/35">
                <span>{tracks.length} faixa{tracks.length !== 1 ? 's' : ''}</span>
                {totalDuration > 0 && <><span>·</span><span>{formatTotalDuration(totalDuration)}</span></>}
                {missingTracks.length > 0 && (
                  <button
                    onClick={() => setShowMissing(true)}
                    className="flex items-center gap-1 text-amber-400/80 hover:text-amber-400 transition-colors ml-1"
                  >
                    <DownloadCloud size={11} />
                    {missingTracks.length} sem arquivo
                  </button>
                )}
              </div>
            </div>

            {/* Action row */}
            <div className="flex items-center gap-2">
              {/* Primary */}
              <button onClick={handlePlayAll} disabled={!tracks.length}
                className="btn-primary flex items-center gap-2 text-sm px-5 py-2.5 disabled:opacity-40">
                <Play size={14} fill="white" /> Reproduzir
              </button>
              <button onClick={handleShuffle} disabled={!tracks.length}
                className="btn-ghost flex items-center gap-2 text-sm px-4 py-2.5 disabled:opacity-40">
                <Shuffle size={14} /> Aleatório
              </button>

              {/* Separator */}
              <div className="w-px h-6 bg-white/10 mx-1" />

              {/* Secondary icon bar */}
              <div className="flex items-center gap-0.5">
                <IconBtn title="Equalizar playlist" onClick={() => setShowEqualize(true)} disabled={tracks.length < 2}>
                  <SlidersHorizontal size={15} />
                </IconBtn>
                <IconBtn title="Adicionar faixas" onClick={() => setShowAdd(true)}>
                  <Plus size={15} />
                </IconBtn>
                <IconBtn title="Exportar playlist" onClick={handleExport} disabled={exporting || !tracks.length}>
                  {exporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                </IconBtn>
                <IconBtn title="Criar no YouTube" onClick={() => setShowYoutubeExport(true)} disabled={!tracks.length}>
                  <Youtube size={15} />
                </IconBtn>
                <IconBtn title="Copiar link do bot (para /nianplay e /group no Discord)" onClick={handleCopyBotLink} disabled={!tracks.length}>
                  {copyingLink ? <Loader2 size={15} className="animate-spin" /> : <Bot size={15} />}
                </IconBtn>
                <IconBtn title="Verificar links das faixas" onClick={() => setShowLinkCheck(true)} disabled={!tracks.length}>
                  <Link2 size={15} />
                </IconBtn>
                <IconBtn
                  title={groupsEnabled ? 'Grupos ativados' : 'Ativar grupos de sequência'}
                  onClick={handleToggleGroups}
                  active={groupsEnabled}
                >
                  <Tag size={15} />
                </IconBtn>
              </div>
            </div>
          </div>
        </div>

        {/* Groups panel — only when enabled */}
        {groupsEnabled && (
          <div className="px-5 pb-4">
            <div className="bg-surface-800/60 border border-white/6 rounded-xl px-4 py-3 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Tag size={11} className="text-brand-400" />
                  <span className="text-xs font-semibold text-brand-300">Grupos de sequência</span>
                  <div className="flex flex-wrap gap-1 ml-1">
                    {groups.map(g => (
                      <span
                        key={g.id}
                        className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border"
                        style={{ borderColor: g.color + '40', backgroundColor: g.color + '15', color: g.color }}
                      >
                        <span className="w-1 h-1 rounded-full" style={{ backgroundColor: g.color }} />
                        {g.name}
                        <span className="opacity-40">{tracks.filter(t => t.group_id === g.id).length}</span>
                        {showGroupPanel && (
                          <button onClick={() => handleDeleteGroup(g.id)} className="opacity-50 hover:opacity-100 ml-0.5">
                            <X size={9} />
                          </button>
                        )}
                      </span>
                    ))}
                    {groups.length === 0 && <span className="text-[10px] text-white/20">Nenhum grupo</span>}
                  </div>
                </div>
                <button onClick={() => setShowGroupPanel(p => !p)} className="text-[10px] text-white/30 hover:text-white/60 transition-colors">
                  {showGroupPanel ? 'Fechar ↑' : 'Gerenciar ↓'}
                </button>
              </div>
              {showGroupPanel && (
                <div className="flex gap-2 pt-1">
                  <input
                    value={newGroupName}
                    onChange={e => setNewGroupName(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleCreateGroup()}
                    placeholder="Nome do novo grupo..."
                    className="input-base flex-1 text-xs py-1.5"
                  />
                  <button onClick={handleCreateGroup} disabled={!newGroupName.trim()}
                    className="btn-primary px-3 text-xs disabled:opacity-40 flex items-center gap-1">
                    <Plus size={11} /> Criar
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Search */}
        <div className="px-5 pb-4">
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/25 pointer-events-none" />
            <input
              type="text"
              placeholder="Buscar na playlist..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="input-base w-full pl-9 text-sm"
            />
            {search && (
              <button onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/25 hover:text-white/60 transition-colors">
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Export toast */}
      {exportToast && (
        <div className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl text-sm shadow-2xl bg-green-700/95 text-white slide-up">
          {exportToast}
        </div>
      )}

      {/* ── Track list ── */}
      <div ref={listScrollRef} className="flex-1 overflow-y-auto px-3 py-2">
        {tracks.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-white/20 gap-3">
            <p className="text-sm">Playlist vazia</p>
            <button onClick={() => setShowAdd(true)} className="btn-ghost text-xs px-3 py-1.5 mt-1 text-white/40">
              Adicionar faixas
            </button>
          </div>
        ) : groupsEnabled && !search.trim() ? (
          /* ── GROUPS VIEW ── */
          (() => {
            const grouped = {}
            groups.forEach(g => { grouped[g.id] = [] })
            tracks.forEach(t => { if (t.group_id && grouped[t.group_id]) grouped[t.group_id].push(t) })
            Object.values(grouped).forEach(arr => arr.sort((a, b) => (a.group_position ?? 0) - (b.group_position ?? 0)))
            const groupsWithTracks = groups.filter(g => grouped[g.id]?.length > 0)
            const ungroupedTracks  = tracks.filter(t => !t.group_id)
            return (
              <div className="flex flex-col gap-0.5">
                {/* Group folders */}
                {groupsWithTracks.map(g => (
                  <GroupFolder
                    key={g.id}
                    group={g}
                    groupTracks={grouped[g.id]}
                    expanded={expandedGroups.has(g.id)}
                    onToggle={() => toggleGroupExpand(g.id)}
                    onPlayGroup={() => handlePlayGroup(g)}
                    onPlay={handlePlay}
                    currentTrack={currentTrack}
                    isPlaying={isPlaying}
                    onReorderGroup={handleReorderGroup}
                  />
                ))}
                {groupsWithTracks.length === 0 && (
                  <p className="text-xs text-white/25 py-3 text-center">
                    Nenhuma faixa foi atribuída a um grupo ainda
                  </p>
                )}
                {/* Ungrouped tracks (virtualized — same 60px slot as the flat view) */}
                {ungroupedTracks.length > 0 && (
                  <>
                    {groupsWithTracks.length > 0 && (
                      <p className="text-xs text-white/25 px-3 pt-4 pb-1 uppercase tracking-wider">
                        Faixas avulsas
                      </p>
                    )}
                    <VirtualRows
                      items={ungroupedTracks}
                      rowHeight={FLAT_ROW_SLOT}
                      scrollRef={listScrollRef}
                      renderRow={(track, i) => {
                      const active = currentTrack?.id === track.id
                      return (
                        <div key={track.id} className="relative pb-0.5" style={{ height: FLAT_ROW_SLOT }}>
                          <div
                            onDoubleClick={() => handlePlay(track)}
                            className={`flex items-center gap-3 px-3 py-2.5 h-full rounded-lg transition-colors group cursor-pointer
                              ${active ? 'bg-brand-600/25 border border-brand-400/20 shadow-sm shadow-black/15' : 'playlist-track-row'}`}
                          >
                            <div className="w-5 shrink-0 flex items-center justify-center">
                              <span className={`text-xs text-white/20 group-hover:hidden ${active ? 'hidden' : ''}`}>{i + 1}</span>
                              <button onClick={() => handlePlay(track)}
                                className={`hidden group-hover:flex items-center justify-center text-brand-400 ${active ? '!flex' : ''}`}>
                                {active && isPlaying ? <span className="text-brand-400 text-xs">▮▮</span> : <Play size={13} fill="currentColor" />}
                              </button>
                            </div>
                            <div className="w-9 h-9 rounded overflow-hidden bg-surface-600 shrink-0">
                              {track.cover_path
                                ? <img src={listCoverSrc(track)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                                : <div className="w-full h-full flex items-center justify-center text-white/20 text-xs">♪</div>
                              }
                            </div>
                            <div className="flex-1 overflow-hidden">
                              <p className={`text-sm font-medium truncate ${active ? 'text-brand-300' : 'text-white'}`}>{track.title}</p>
                              <p className="text-xs text-white/40 truncate">{track.artist}
                                {!track.file_path && <span className="ml-2 text-amber-400/70">· sem arquivo</span>}
                              </p>
                            </div>
                            {/* Tag button to assign to a group */}
                            <div className="shrink-0" onClick={e => e.stopPropagation()}>
                              <button
                                onMouseDown={e => openGroupDropdown(e, track.id)}
                                className="opacity-0 group-hover:opacity-100 btn-ghost p-1 text-white/30 hover:text-brand-400 transition-all"
                                title="Adicionar ao grupo"
                              >
                                <Tag size={12} />
                              </button>
                            </div>
                            <button onClick={e => { e.stopPropagation(); handleRemove(track.id) }}
                              className="opacity-0 group-hover:opacity-100 btn-ghost p-1 text-white/30 hover:text-red-400 transition-all shrink-0">
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      )
                      }}
                    />
                  </>
                )}
              </div>
            )
          })()
        ) : (
          /* ── FLAT VIEW (groups OFF or searching) ── */
          (() => {
            const displayed = search.trim()
              ? tracks.filter(t => (t.title + t.artist).toLowerCase().includes(search.toLowerCase()))
              : tracks
            if (displayed.length === 0) {
              return (
                <div className="flex flex-col items-center justify-center py-16 text-white/20 gap-3">
                  <p className="text-sm">Nenhum resultado</p>
                </div>
              )
            }
            const groupsMap = groups.reduce((m, g) => { m[g.id] = g; return m }, {})
            const canDrag = !search.trim() && tracks.length > 1   // a search shows only part of the list
            return (
              <VirtualRows
                keepIndex={drag?.from ?? null}
                items={displayed}
                rowHeight={FLAT_ROW_SLOT}
                scrollRef={listScrollRef}
                renderRow={(track, i) => {
                  const active     = currentTrack?.id === track.id
                  const trackGroup = track.group_id ? groupsMap[track.group_id] : null
                  const dragging   = drag?.from === i
                  return (
                    // Fixed slot: 58px row + 2px gap (pb-0.5) — must equal FLAT_ROW_SLOT
                    <div key={track.id} data-drag-row className="relative pb-0.5" style={{ height: FLAT_ROW_SLOT, ...rowStyle(i) }}
                      onDragStart={e => e.preventDefault()}   // the browser's own drag of the cover image
                      onPointerDown={canDrag ? e => { if (!e.target.closest('button')) startDrag(e, i) } : undefined}>
                      {trackGroup && (
                        <div className="absolute left-0 top-1.5 bottom-2 w-0.5 rounded-full" style={{ backgroundColor: trackGroup.color }} />
                      )}
                      <div
                        onDoubleClick={() => handlePlay(track)}
                        className={`flex items-center gap-3 py-2.5 h-full rounded-lg transition-colors group cursor-pointer
                          ${trackGroup ? 'pl-4 pr-3' : 'px-3'}
                          ${active ? 'bg-brand-600/25 border border-brand-400/20 shadow-sm shadow-black/15' : 'playlist-track-row'}
                          ${dragging ? '!bg-surface-600 ring-1 ring-brand-400/50 shadow-xl shadow-black/50' : ''}`}
                      >
                        {canDrag && (
                          <GripVertical size={13} aria-hidden
                            className={`shrink-0 -mr-1 cursor-grab ${dragging ? 'text-brand-400' : 'text-white/20 group-hover:text-white/45'}`} />
                        )}
                        <div className="w-5 shrink-0 flex items-center justify-center">
                          <span className={`text-xs text-white/20 group-hover:hidden ${active ? 'hidden' : ''}`}>{i + 1}</span>
                          <button onClick={() => handlePlay(track)}
                            className={`hidden group-hover:flex items-center justify-center text-brand-400 ${active ? '!flex' : ''}`}>
                            {active && isPlaying ? <span className="text-brand-400 text-xs">▮▮</span> : <Play size={13} fill="currentColor" />}
                          </button>
                        </div>
                        <div className="w-9 h-9 rounded overflow-hidden bg-surface-600 shrink-0">
                          {track.cover_path
                            ? <img src={listCoverSrc(track)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                            : <div className="w-full h-full flex items-center justify-center text-white/20 text-xs">♪</div>
                          }
                        </div>
                        <div className="flex-1 overflow-hidden">
                          <p className={`text-sm font-medium truncate ${active ? 'text-brand-300' : 'text-white'}`}>{track.title}</p>
                          <p className="text-xs text-white/40 truncate flex items-center gap-1.5">
                            <span className="truncate">{track.artist}</span>
                            {!track.file_path && <span className="text-amber-400/70 shrink-0">· sem arquivo</span>}
                            {trackGroup && (
                              <span className="shrink-0 text-xs px-1.5 rounded-full border"
                                style={{ borderColor: trackGroup.color + '50', color: trackGroup.color, backgroundColor: trackGroup.color + '15' }}>
                                {trackGroup.name}
                              </span>
                            )}
                          </p>
                        </div>
                        {track.gain != null && track.gain !== 0 && (
                          <span className="text-xs text-brand-400/60 shrink-0">{track.gain > 0 ? '+' : ''}{track.gain}dB</span>
                        )}
                        <button onClick={e => { e.stopPropagation(); playNext(track) }}
                          className="opacity-0 group-hover:opacity-100 btn-ghost p-1 text-white/30 hover:text-brand-400 transition-all shrink-0" title="Tocar a seguir">
                          <ListPlus size={13} />
                        </button>
                        {/* Group tag button */}
                        <div className="shrink-0" onClick={e => e.stopPropagation()}>
                          <button
                            onMouseDown={e => openGroupDropdown(e, track.id)}
                            className={`btn-ghost p-1 transition-all ${trackGroup ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                            style={trackGroup ? { color: trackGroup.color } : {}}
                            title={trackGroup ? `Grupo: ${trackGroup.name}` : 'Adicionar ao grupo'}
                          >
                            <Tag size={12} />
                          </button>
                        </div>
                        <button onClick={e => { e.stopPropagation(); setMaestroTrack(track) }}
                          className="opacity-0 group-hover:opacity-100 btn-ghost p-1 text-white/30 hover:text-white transition-all shrink-0" title="Painel do Maestro">
                          <Settings2 size={13} />
                        </button>
                        <button onClick={e => { e.stopPropagation(); handleRemove(track.id) }}
                          className="opacity-0 group-hover:opacity-100 btn-ghost p-1 text-white/30 hover:text-red-400 transition-all shrink-0">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  )
                }}
              />
            )
          })()
        )}
      </div>

      {maestroTrack && (
        <MaestroModal
          track={maestroTrack}
          onClose={() => setMaestroTrack(null)}
          onSave={async (updated) => {
            if (window.electron) await window.electron.library.updateTrack(updated)
            setTracks(prev => prev.map(t => t.id === updated.id ? { ...t, ...updated } : t))
            updateQueuedTrack(updated)
            setMaestroTrack(null)
          }}
        />
      )}
      {showEqualize && <EqualizeModal playlist={playlist} tracks={tracks} onClose={() => setShowEqualize(false)} />}
      {showYoutubeExport && (
        <YoutubeExportModal
          playlist={playlist}
          onClose={() => setShowYoutubeExport(false)}
          onDone={(res) => {
            setExportToast(`YouTube: ${res.added} vídeos adicionados`)
            setTimeout(() => setExportToast(null), 3000)
          }}
        />
      )}
      {showLinkCheck && (
        <LinkCheckModal
          tracks={tracks}
          onClose={() => setShowLinkCheck(false)}
          onSaved={updated => {
            const byId = new Map(updated.map(u => [u.id, u.yt_url]))
            setTracks(prev => prev.map(t => byId.has(t.id) ? { ...t, yt_url: byId.get(t.id) } : t))
            const current = tracks.filter(t => byId.has(t.id))
            current.forEach(t => updateQueuedTrack({ ...t, yt_url: byId.get(t.id) }))
          }}
        />
      )}
      {showMissing && (
        <DownloadMissingModal
          tracks={tracks.filter(t => !t.file_path)}
          onClose={() => setShowMissing(false)}
          onLinked={() => loadTracks()}
        />
      )}
      {showAdd && (
        <AddTracksModal
          playlistId={playlist.id}
          currentTrackIds={currentIds}
          onClose={() => setShowAdd(false)}
          onAdded={loadTracks}
        />
      )}

      {/* Group assignment dropdown — fixed-position so it's never clipped by overflow */}
      {assigningTrack && dropdownPos && (() => {
        const t = tracks.find(tr => tr.id === assigningTrack)
        if (!t) return null
        return (
          <div
            className="fixed z-[300] bg-surface-700 border border-white/10 rounded-xl shadow-2xl py-1 overflow-hidden"
            style={{ top: dropdownPos.top, right: dropdownPos.right, minWidth: '160px' }}
            onMouseDown={e => e.stopPropagation()}
          >
            {groups.map(g => (
              <button
                key={g.id}
                onClick={() => handleSetTrackGroup(t.id, t.group_id === g.id ? null : g.id)}
                className="w-full flex items-center gap-2 px-3 py-2 hover:bg-white/10 text-left text-xs"
                style={{ color: g.color }}
              >
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: g.color }} />
                <span className="flex-1">{g.name}</span>
                {t.group_id === g.id && <Check size={10} className="shrink-0" />}
              </button>
            ))}
            {t.group_id && (
              <button
                onClick={() => handleSetTrackGroup(t.id, null)}
                className="w-full flex items-center gap-2 px-3 py-2 hover:bg-white/10 text-left text-xs text-white/40 border-t border-white/5 mt-1 pt-1"
              >
                <X size={11} /> Remover do grupo
              </button>
            )}
            {groups.length === 0 && (
              <p className="px-3 py-2 text-xs text-white/30">Crie um grupo primeiro</p>
            )}
          </div>
        )
      })()}
    </div>
  )
}
