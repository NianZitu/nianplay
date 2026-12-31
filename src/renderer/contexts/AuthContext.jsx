import React, { createContext, useContext, useEffect, useState, useCallback } from 'react'
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updateProfile,
  signInWithPopup,
  GoogleAuthProvider,
  sendPasswordResetEmail,
} from 'firebase/auth'
import {
  doc, collection, getDocs, setDoc, deleteDoc,
  writeBatch, serverTimestamp, getDoc, query, where,
} from 'firebase/firestore'
import { auth, db, trackCloudId, playlistCloudId, normalizePlaylistName } from '../firebase'
import { urlKey, canonicalUrl } from '../utils/mediaUrl'
import { sortByPosition, sortGroups, mergeOrder, sameOrder } from '../utils/cloudOrder'

const AuthContext = createContext(null)
const DEFAULT_PROFILE = { displayName: '', avatarDataUrl: '', frame: 'classic' }

export function useAuth() {
  return useContext(AuthContext)
}

// ─── Firestore batch helper (Firestore limit: 500 ops/batch) ─────────────────
async function commitInChunks(ops) {
  const SIZE = 400
  for (let i = 0; i < ops.length; i += SIZE) {
    const batch = writeBatch(db)
    ops.slice(i, i + SIZE).forEach(fn => fn(batch))
    await batch.commit()
  }
}

// ─── Delete ALL cloud data for a user (full replace before re-upload) ────────
async function deleteAllCloudData(uid) {
  const delOps = []

  // Tracks
  const tSnap = await getDocs(collection(db, 'users', uid, 'tracks'))
  tSnap.docs.forEach(d => delOps.push(b => b.delete(d.ref)))

  // Playlists + subcollections
  const plSnap = await getDocs(collection(db, 'users', uid, 'playlists'))
  for (const plDoc of plSnap.docs) {
    const [ptSnap, grpSnap] = await Promise.all([
      getDocs(collection(db, 'users', uid, 'playlists', plDoc.id, 'tracks')),
      getDocs(collection(db, 'users', uid, 'playlists', plDoc.id, 'groups')),
    ])
    ptSnap.docs.forEach(d  => delOps.push(b => b.delete(d.ref)))
    grpSnap.docs.forEach(d => delOps.push(b => b.delete(d.ref)))
    delOps.push(b => b.delete(plDoc.ref))
  }

  if (delOps.length > 0) await commitInChunks(delOps)
}

function publicMediaUrl(src) {
  if (!src) return ''
  return /^https?:\/\//.test(src) ? src : ''
}

function normalizeCutSegments(cuts) {
  return (Array.isArray(cuts) ? cuts : [])
    .map(cut => ({
      start: Number(cut.start) || 0,
      end: Number(cut.end) || 0,
      label: cut.label || '',
    }))
    .filter(cut => cut.end > cut.start)
    .sort((a, b) => a.start - b.start)
}

function trackKey(track) {
  return `${(track.title || '').toLowerCase().trim()}|${(track.artist || '').toLowerCase().trim()}|${Math.round(track.duration || 0)}`
}

function findTrackMatch(tracks, target) {
  if (!target) return null
  // Same video in any link format (youtu.be, &list=, ?si=...) counts as the same link
  const key = urlKey(target.yt_url)
  if (key) {
    const byUrl = tracks.find(t => urlKey(t.yt_url) === key)
    if (byUrl) return byUrl
  }

  const duration = Math.round(target.duration || 0)
  const title = (target.title || '').toLowerCase().trim()
  const artist = (target.artist || '').toLowerCase().trim()
  const album = (target.album || '').toLowerCase().trim()

  let matches = tracks.filter(t =>
    (t.title || '').toLowerCase().trim() === title &&
    (t.artist || '').toLowerCase().trim() === artist &&
    Math.abs(Math.round(t.duration || 0) - duration) <= 2
  )
  if (matches.length === 1) return matches[0]

  matches = tracks.filter(t =>
    (t.title || '').toLowerCase().trim() === title &&
    (t.artist || '').toLowerCase().trim() === artist &&
    (t.album || '').toLowerCase().trim() === album
  )
  if (matches.length === 1) return matches[0]

  matches = tracks.filter(t =>
    (t.title || '').toLowerCase().trim() === title &&
    (t.artist || '').toLowerCase().trim() === artist
  )
  return matches.length === 1 ? matches[0] : null
}

// Same link, or the same length: safe to take the cloud's cuts for this file
function sameRecording(a, b) {
  const key = urlKey(a.yt_url)
  if (key && key === urlKey(b.yt_url)) return true
  return Math.abs(Math.round(a.duration || 0) - Math.round(b.duration || 0)) <= 2
}

export function AuthProvider({ children }) {
  const [user,       setUser]       = useState(undefined) // undefined = loading
  const [accountProfile, setAccountProfile] = useState(DEFAULT_PROFILE)
  const [syncStatus, setSyncStatus] = useState({ uploading: false, downloading: false, error: null, lastSync: null })

  // ── Auth state listener ────────────────────────────────────────────────────
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, u => setUser(u ?? null))
    return unsub
  }, [])

  useEffect(() => {
    let cancelled = false
    async function loadAccountProfile() {
      const local = await window.electron?.settings?.get?.('accountProfile').catch(() => null)
      let next = { ...DEFAULT_PROFILE, ...(local || {}) }

      if (user) {
        if (!next.displayName) next.displayName = user.displayName || ''
        if (!next.avatarDataUrl && user.photoURL?.startsWith('data:image/')) next.avatarDataUrl = user.photoURL

        try {
          const snap = await getDoc(doc(db, 'users', user.uid, 'profile', 'customization'))
          if (snap.exists()) next = { ...next, ...snap.data() }
        } catch (e) {
          console.warn('[Profile] Cloud profile unavailable:', e)
        }
      }

      if (!cancelled) setAccountProfile(next)
    }

    loadAccountProfile()
    return () => { cancelled = true }
  }, [user])

  // ── Auth actions ───────────────────────────────────────────────────────────
  async function login(email, password) {
    await signInWithEmailAndPassword(auth, email, password)
  }

  async function register(email, password, displayName) {
    const { user: u } = await createUserWithEmailAndPassword(auth, email, password)
    if (displayName) await updateProfile(u, { displayName })
  }

  async function logout() {
    await signOut(auth)
  }

  async function loginWithGoogle() {
    const provider = new GoogleAuthProvider()
    await signInWithPopup(auth, provider)
  }

  async function sendPasswordReset(email) {
    await sendPasswordResetEmail(auth, email)
  }

  async function updateAccountProfile(profile) {
    const next = {
      displayName: (profile.displayName || '').trim(),
      avatarDataUrl: profile.avatarDataUrl || '',
      frame: profile.frame || 'classic',
    }

    await window.electron?.settings?.set?.('accountProfile', next)
    setAccountProfile(next)

    if (auth.currentUser) {
      await updateProfile(auth.currentUser, {
        displayName: next.displayName || auth.currentUser.displayName || '',
      })
      await setDoc(doc(db, 'users', auth.currentUser.uid, 'profile', 'customization'), {
        ...next,
        updatedAt: serverTimestamp(),
      }, { merge: true })
    }

    return next
  }

  // ── Upload local → cloud ──────────────────────────────────────────────────
  const syncToCloud = useCallback(async () => {
    if (!user) return
    setSyncStatus(s => ({ ...s, uploading: true, error: null }))
    try {
      const [tracks, playlists] = await Promise.all([
        window.electron.library.getTracks(),
        window.electron.playlists.getAll(),
      ])

      // Same name = same cloud document: never upload two local playlists with the same name
      // (they would merge). The app keeps names unique; this is a last safety net.
      const seenNames = new Map()
      const repeated = new Set()
      for (const pl of (playlists || [])) {
        const key = normalizePlaylistName(pl.name)
        if (seenNames.has(key)) repeated.add(pl.name)
        seenNames.set(key, true)
      }
      if (repeated.size) {
        throw new Error(`Há playlists com o mesmo nome (${[...repeated].join(', ')}). Renomeie antes de enviar para a nuvem.`)
      }

      // Wipe existing cloud data so stale entries don't linger after edits/deletes
      await deleteAllCloudData(user.uid)

      const ops = []
      const communityOps = []
      const publishedIds = new Set()

      // Tracks
      for (const t of (tracks || [])) {
        const id  = trackCloudId(t)
        const ref = doc(db, 'users', user.uid, 'tracks', id)
        ops.push(batch => batch.set(ref, {
          title:     t.title     || '',
          artist:    t.artist    || '',
          album:     t.album     || '',
          duration:  t.duration  || 0,
          yt_url:    canonicalUrl(t.yt_url),
          cover_url: t.cover_url || '',
          lyrics:    t.lyrics    || '',
          gain:      t.gain      || 0,
          cut_segments: normalizeCutSegments(t.cut_segments),
          updatedAt: serverTimestamp(),
        }, { merge: true }))
      }

      // Playlists + their tracks + groups
      for (const pl of (playlists || [])) {
        const plId  = playlistCloudId(pl, user.uid)
        publishedIds.add(plId)
        const plRef = doc(db, 'users', user.uid, 'playlists', plId)
        ops.push(batch => batch.set(plRef, {
          name:            pl.name            || '',
          cover_url:       pl.cover_url       || '',
          created_at:      pl.created_at      || '',
          groups_enabled:  pl.groups_enabled  || false,
          updatedAt:       serverTimestamp(),
        }, { merge: true }))

        // Playlist groups
        const plGroups  = await window.electron.playlists.getGroups(pl.id)
        const groupById = (plGroups || []).reduce((m, g) => { m[g.id] = g; return m }, {})
        for (const [gIndex, g] of (plGroups || []).entries()) {
          const gCloudId = `g_${(g.name || '').toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '')}`
          const gRef = doc(db, 'users', user.uid, 'playlists', plId, 'groups', gCloudId)
          ops.push(batch => batch.set(gRef, {
            name:       g.name       || '',
            color:      g.color      || '',
            created_at: g.created_at || 0,
            position:   gIndex,
          }, { merge: true }))
        }

        // Playlist tracks (with group assignment)
        const plTracks = await window.electron.playlists.getTracks(pl.id)
        const communityTracks = []
        for (const t of (plTracks || [])) {
          const tId   = trackCloudId(t)
          const ptRef = doc(db, 'users', user.uid, 'playlists', plId, 'tracks', tId)
          const grp   = t.group_id ? groupById[t.group_id] : null
          ops.push(batch => batch.set(ptRef, {
            track_cloud_id:  tId,
            title:          t.title  || '',
            artist:         t.artist || '',
            album:          t.album || '',
            duration:       t.duration || 0,
            yt_url:         canonicalUrl(t.yt_url),
            cover_url:      publicMediaUrl(t.cover_url || t.cover_path),
            lyrics:         t.lyrics || '',
            gain:           t.gain || 0,
            cut_segments:   normalizeCutSegments(t.cut_segments),
            position:       t.position     || 0,
            group_name:     grp?.name      || null,
            group_position: grp ? (t.group_position ?? 0) : null,
          }, { merge: true }))

          communityTracks.push({
            title:          t.title     || '',
            artist:         t.artist    || '',
            album:          t.album     || '',
            duration:       t.duration  || 0,
            yt_url:         canonicalUrl(t.yt_url),
            cover_url:      publicMediaUrl(t.cover_url || t.cover_path),
            lyrics:         t.lyrics    || '',
            gain:           t.gain      || 0,
            cut_segments:   normalizeCutSegments(t.cut_segments),
            group_name:     grp?.name   || null,
            group_position: grp ? (t.group_position ?? 0) : null,
          })
        }

        const communityRef = doc(db, 'communityPlaylists', plId)
        const ownerName = accountProfile.displayName || user.displayName || user.email?.split('@')[0] || 'Ouvinte NianPlay'
        communityOps.push(batch => batch.set(communityRef, {
          name:           pl.name           || '',
          cover_url:      publicMediaUrl(pl.cover_url),
          owner_uid:      user.uid,
          owner_name:     ownerName,
          owner_avatar:   accountProfile.avatarDataUrl || '',
          owner_frame:    accountProfile.frame || 'classic',
          groups_enabled: pl.groups_enabled || false,
          trackCount:     communityTracks.length,
          updatedAt:      serverTimestamp(),
          tracks:         communityTracks,
          groups:         (plGroups || []).map(g => ({
            name:       g.name       || '',
            color:      g.color      || '',
            created_at: g.created_at || 0,
          })),
        }))   // full replace: the cloud copy is exactly the local playlist
      }

      await commitInChunks(ops)

      try {
        if (communityOps.length > 0) await commitInChunks(communityOps)
      } catch (communityError) {
        console.warn('[Sync] Community publish skipped:', communityError)
      }

      // Remove this account's community copies that are not current anymore (deleted/renamed
      // playlists and the duplicates older versions left behind)
      try {
        const mine = await getDocs(query(collection(db, 'communityPlaylists'), where('owner_uid', '==', user.uid)))
        const stale = mine.docs.filter(d => !publishedIds.has(d.id))
        if (stale.length) {
          await commitInChunks(stale.map(d => b => b.delete(d.ref)))
          console.log(`[Sync] Removed ${stale.length} old community copy(ies)`)
        }
      } catch (cleanupError) {
        console.warn('[Sync] Could not remove old community copies:', cleanupError)
      }

      setSyncStatus(s => ({ ...s, uploading: false, lastSync: Date.now() }))
    } catch (e) {
      console.error('[Sync] Upload failed:', e)
      setSyncStatus(s => ({ ...s, uploading: false, error: e.message }))
    }
  }, [user, accountProfile])

  // ── Download cloud → local ─────────────────────────────────────────────────
  const syncFromCloud = useCallback(async () => {
    if (!user) return
    setSyncStatus(s => ({ ...s, downloading: true, error: null }))
    try {
      // The phone has no cut editor and doesn't send to the cloud: there the cloud's order and
      // cuts always win. On a computer the local playlist is the original and isn't rearranged.
      const mirror = Boolean(window.nianplayPlatform?.mobile)

      const localTracks = await window.electron.library.getTracks()
      const localUrlSet  = new Set((localTracks || []).map(t => urlKey(t.yt_url)).filter(Boolean))
      const localMetaSet = new Set((localTracks || []).map(trackKey))

      // Fetch cloud tracks
      const tracksSnap = await getDocs(collection(db, 'users', user.uid, 'tracks'))
      const newTracks  = []
      const mergeTrackOps = []
      tracksSnap.forEach(d => {
        const t   = d.data()
        const existing = findTrackMatch(localTracks || [], t)
        if (existing) {
          const mergedCuts = normalizeCutSegments(t.cut_segments)
          const localCuts  = normalizeCutSegments(existing.cut_segments)
          const needsCutMerge = mirror && Array.isArray(t.cut_segments) && sameRecording(existing, t)
            ? JSON.stringify(mergedCuts) !== JSON.stringify(localCuts)     // edited or removed on the computer
            : mergedCuts.length > 0 && localCuts.length === 0
          if (needsCutMerge || (!existing.lyrics && t.lyrics) || (!existing.yt_url && t.yt_url)) {
            mergeTrackOps.push(window.electron.library.updateTrack({
              ...existing,
              yt_url: existing.yt_url || t.yt_url || '',
              lyrics: existing.lyrics || t.lyrics || '',
              cut_segments: needsCutMerge ? mergedCuts : normalizeCutSegments(existing.cut_segments),
            }))
          }
          return
        }
        if (urlKey(t.yt_url) && localUrlSet.has(urlKey(t.yt_url))) return   // already exists by URL
        const key = trackKey(t)
        if (localMetaSet.has(key)) return                    // already exists by meta
        newTracks.push(t)
      })
      if (mergeTrackOps.length > 0) await Promise.all(mergeTrackOps)

      // Import missing tracks into local library as virtual entries (no file_path)
      for (const t of newTracks) {
        await window.electron.library.importVirtualTrack({
          title:     t.title    || '',
          artist:    t.artist   || '',
          album:     t.album    || '',
          duration:  t.duration || 0,
          yt_url:    canonicalUrl(t.yt_url),
          cover_url: t.cover_url || '',
          lyrics:    t.lyrics   || '',
          gain:      t.gain     || 0,
          cut_segments: normalizeCutSegments(t.cut_segments),
          file_path: '',
        })
      }

      // Fetch cloud playlists
      const localPlaylists = await window.electron.playlists.getAll()

      const playlistsSnap = await getDocs(collection(db, 'users', user.uid, 'playlists'))
      for (const plDoc of playlistsSnap.docs) {
        const pl = plDoc.data()
        const plName = normalizePlaylistName(pl.name)

        let localPl = (localPlaylists || []).find(p => normalizePlaylistName(p.name) === plName)
        let created = false
        if (!localPl) {
          // Create playlist
          localPl = await window.electron.playlists.create({ name: pl.name, cover_url: pl.cover_url })
          created = true
        }

        if (!localPl?.id) continue

        // "Grupos de sequência" on/off comes from the cloud too (it used to stay off after a
        // download). On a computer only for playlists created here, so a local choice isn't
        // overridden; the iPhone app just mirrors the cloud.
        if ((created || window.nianplayPlatform?.mobile) && Boolean(pl.groups_enabled) !== Boolean(localPl.groups_enabled)) {
          const toggled = await window.electron.playlists.toggleGroups(localPl.id)
          if (toggled) localPl = { ...localPl, groups_enabled: toggled.groups_enabled }
        }

        // Fetch playlist tracks from cloud and add missing ones
        const ptSnap        = await getDocs(collection(db, 'users', user.uid, 'playlists', plDoc.id, 'tracks'))
        const cloudPlTracks = sortByPosition(ptSnap.docs.map(d => d.data()))   // Firestore's own order is by id
        const localPlTracks = await window.electron.playlists.getTracks(localPl.id)
        const localPtKeys   = new Set((localPlTracks || []).map(trackKey))

        const allTracks = await window.electron.library.getTracks()
        for (const pt of cloudPlTracks) {
          const key = trackKey(pt)
          if (localPtKeys.has(key)) continue
          let match = findTrackMatch(allTracks || [], pt)
          if (!match) {
            const payload = {
              title:     pt.title    || '',
              artist:    pt.artist   || '',
              album:     pt.album    || '',
              duration:  pt.duration || 0,
              yt_url:    pt.yt_url   || '',
              cover_url: pt.cover_url || '',
              lyrics:    pt.lyrics   || '',
              gain:      pt.gain     || 0,
              cut_segments: normalizeCutSegments(pt.cut_segments),
              file_path: '',
            }
            const imported = await window.electron.library.importVirtualTrack(payload)
            if (imported?.id) {
              // Avoid re-fetching the whole library for every imported track:
              // reuse the local copy, or build the entry from what was just sent
              match = allTracks.find(t => t.id === imported.id)
              if (!match) {
                match = { ...payload, id: imported.id }
                allTracks.push(match)
              }
            }
          }
          if (match) {
            const mergedCuts = normalizeCutSegments(pt.cut_segments)
            if (mergedCuts.length > 0 && normalizeCutSegments(match.cut_segments).length === 0) {
              await window.electron.library.updateTrack({ ...match, cut_segments: mergedCuts })
              match.cut_segments = mergedCuts
            }
            await window.electron.playlists.addTrack(localPl.id, match.id)
          }
        }

        // ── Restore groups ──────────────────────────────────────────────────
        const groupsSnap  = await getDocs(collection(db, 'users', user.uid, 'playlists', plDoc.id, 'groups'))
        if (!groupsSnap.empty) {
          const localGroups    = await window.electron.playlists.getGroups(localPl.id)
          const groupNameToId  = {}
          const cloudGroupIds  = []

          // Build / reuse local groups
          for (const g of sortGroups(groupsSnap.docs.map(d => d.data()))) {
            const existing = localGroups.find(lg => (lg.name || '').toLowerCase() === (g.name || '').toLowerCase())
            if (existing) {
              groupNameToId[g.name] = existing.id
              cloudGroupIds.push(existing.id)
            } else {
              const created = await window.electron.playlists.createGroup(localPl.id, g.name)
              if (created?.id) { groupNameToId[g.name] = created.id; cloudGroupIds.push(created.id) }
            }
          }

          // Apply group membership to local playlist tracks
          const freshPlTracks = await window.electron.playlists.getTracks(localPl.id)
          for (const pt of cloudPlTracks) {
            if (!pt.group_name || !(pt.group_name in groupNameToId)) continue
            const groupId  = groupNameToId[pt.group_name]
            const localMatch = findTrackMatch(freshPlTracks, pt)
            const position   = pt.group_position ?? 0
            const outdated   = mirror && (localMatch?.group_id !== groupId || localMatch?.group_position !== position)
            if (localMatch && (!localMatch.group_id || outdated)) {
              await window.electron.playlists.setTrackGroup(localPl.id, localMatch.id, groupId, position)
            }
          }

          if (mirror) {
            const groupIds = (await window.electron.playlists.getGroups(localPl.id)).map(g => g.id)
            const ordered  = mergeOrder(groupIds, cloudGroupIds)
            if (!sameOrder(groupIds, ordered)) await window.electron.playlists.reorderGroups(localPl.id, ordered)
          }
        }

        // ── Order of the songs ──────────────────────────────────────────────
        // Also repairs the playlists that older versions downloaded out of order
        if (mirror || created) {
          const now      = await window.electron.playlists.getTracks(localPl.id)
          const idByKey  = new Map(now.map(t => [trackKey(t), t.id]))
          const cloudIds = cloudPlTracks.map(pt => findTrackMatch(now, pt)?.id ?? idByKey.get(trackKey(pt))).filter(Boolean)
          const nowIds   = now.map(t => t.id)
          const ordered  = mergeOrder(nowIds, cloudIds)
          if (!sameOrder(nowIds, ordered)) await window.electron.playlists.reorder(localPl.id, ordered)
        }
      }

      setSyncStatus(s => ({ ...s, downloading: false, lastSync: Date.now() }))
    } catch (e) {
      console.error('[Sync] Download failed:', e)
      setSyncStatus(s => ({ ...s, downloading: false, error: e.message }))
    }
  }, [user])

  const value = {
    user,
    accountProfile,
    syncStatus,
    login,
    register,
    logout,
    loginWithGoogle,
    sendPasswordReset,
    updateAccountProfile,
    syncToCloud,
    syncFromCloud,
  }

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}
