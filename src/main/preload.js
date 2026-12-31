const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electron', {
  app: {
    getVersion: () => ipcRenderer.invoke('app:getVersion'),
    openYoutube: (url) => ipcRenderer.invoke('app:openYoutube', url),
  },

  // Window controls
  window: {
    minimize:    () => ipcRenderer.invoke('window:minimize'),
    maximize:    () => ipcRenderer.invoke('window:maximize'),
    close:       () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  },

  // Library
  library: {
    scan:        (folderPath) => ipcRenderer.invoke('library:scan', folderPath),
    getTracks:   ()           => ipcRenderer.invoke('library:getTracks'),
    updateTrack: (track)      => ipcRenderer.invoke('library:updateTrack', track),
    getTrack:    (id)         => ipcRenderer.invoke('library:getTrack', id),
    removeTrack: (id)         => ipcRenderer.invoke('library:removeTrack', id),
    clearAll:    ()           => ipcRenderer.invoke('library:clearAll'),
    chooseFolder: ()          => ipcRenderer.invoke('library:chooseFolder'),
    exportAll:          ()      => ipcRenderer.invoke('library:exportAll'),
    importAll:          ()      => ipcRenderer.invoke('library:importAll'),
    importVirtualTrack: (track) => ipcRenderer.invoke('library:importVirtualTrack', track),
    // Fired when background cover thumbnails were generated — reload tracks to use them
    onThumbsUpdated: (cb) => {
      const handler = () => cb()
      ipcRenderer.on('library:thumbsUpdated', handler)
      return () => ipcRenderer.removeListener('library:thumbsUpdated', handler)
    },
  },

  // Cuts: file with exact seeking for a track, and its waveform (see main/preciseAudio.js)
  audio: {
    precise:  (filePath) => ipcRenderer.invoke('audio:precise', filePath),
    waveform: (filePath) => ipcRenderer.invoke('audio:waveform', filePath),
  },

  // Downloads
  downloader: {
    start:          (opts) => ipcRenderer.invoke('downloader:start', opts),
    startForTrack:  (opts) => ipcRenderer.invoke('downloader:startForTrack', opts),
    cancel:         (id)   => ipcRenderer.invoke('downloader:cancel', id),
    getQueue:       ()     => ipcRenderer.invoke('downloader:getQueue'),
    ytdlpStatus:    ()     => ipcRenderer.invoke('downloader:ytdlpStatus'),
    onProgress:  (cb)   => {
      const handler = (_, data) => cb(data)
      ipcRenderer.on('downloader:progress', handler)
      return () => ipcRenderer.removeListener('downloader:progress', handler)
    },
  },

  // Playlists
  playlists: {
    getAll:             ()                                      => ipcRenderer.invoke('playlists:getAll'),
    create:             (opts)                                  => ipcRenderer.invoke('playlists:create', opts),
    update:             (opts)                                  => ipcRenderer.invoke('playlists:update', opts),
    delete:             (id)                                    => ipcRenderer.invoke('playlists:delete', id),
    getTracks:          (playlistId)                            => ipcRenderer.invoke('playlists:getTracks', playlistId),
    addTrack:           (playlistId, trackId)                   => ipcRenderer.invoke('playlists:addTrack', { playlistId, trackId }),
    removeTrack:        (playlistId, trackId)                   => ipcRenderer.invoke('playlists:removeTrack', { playlistId, trackId }),
    reorder:            (playlistId, orderedTrackIds)           => ipcRenderer.invoke('playlists:reorder', { playlistId, orderedTrackIds }),
    reorderGroup:       (playlistId, groupId, orderedTrackIds)  => ipcRenderer.invoke('playlists:reorderGroup', { playlistId, groupId, orderedTrackIds }),
    chooseCover:        ()                                      => ipcRenderer.invoke('playlists:chooseCover'),
    searchImageBrowser: (query)                                 => ipcRenderer.invoke('playlists:searchImageBrowser', query),
    export:             (id)                                    => ipcRenderer.invoke('playlists:export', id),
    import:             ()                                      => ipcRenderer.invoke('playlists:import'),
    importCommunity:    (playlistData)                          => ipcRenderer.invoke('playlists:importCommunity', playlistData),
    duplicate:          (id)                                    => ipcRenderer.invoke('playlists:duplicate', id),
    merge:              (opts)                                  => ipcRenderer.invoke('playlists:merge', opts),
    toggleGroups:       (id)                                    => ipcRenderer.invoke('playlists:toggleGroups', id),
    createGroup:        (playlistId, name)                      => ipcRenderer.invoke('playlists:createGroup', { playlistId, name }),
    deleteGroup:        (groupId)                               => ipcRenderer.invoke('playlists:deleteGroup', groupId),
    setTrackGroup:      (playlistId, trackId, groupId, position) => ipcRenderer.invoke('playlists:setTrackGroup', { playlistId, trackId, groupId, position }),
    getGroups:          (playlistId)                            => ipcRenderer.invoke('playlists:getGroups', playlistId),
    isNameTaken:        (name, exceptId)                        => ipcRenderer.invoke('playlists:isNameTaken', { name, exceptId }),
  },

  // Spotify
  spotify: {
    resolve: (url) => ipcRenderer.invoke('spotify:resolve', url),
  },

  // YouTube Search
  ytSearch: {
    search: (query) => ipcRenderer.invoke('ytSearch:search', query),
  },

  // YouTube playlist export
  youtube: {
    exportPlaylist: (opts) => ipcRenderer.invoke('youtube:exportPlaylist', opts),
  },

  // LUFS / Equalization
  lufs: {
    measure:          (filePath)                         => ipcRenderer.invoke('lufs:measure', filePath),
    equalizePlaylist: (anchorTrackId, playlistId)        => ipcRenderer.invoke('lufs:equalizePlaylist', { anchorTrackId, playlistId }),
    onProgress:       (cb) => {
      const handler = (_, data) => cb(data)
      ipcRenderer.on('lufs:progress', handler)
      return () => ipcRenderer.removeListener('lufs:progress', handler)
    },
  },

  // Lyrics
  lyrics: {
    fetch: (opts) => ipcRenderer.invoke('lyrics:fetch', opts),
  },

  // Settings
  settings: {
    get:    (key)        => ipcRenderer.invoke('settings:get', key),
    set:    (key, value) => ipcRenderer.invoke('settings:set', key, value),
    getAll: ()           => ipcRenderer.invoke('settings:getAll'),
  },

  // Player session (queue + playback state, stored apart from settings)
  player: {
    getSession: ()      => ipcRenderer.invoke('player:getSession'),
    saveState:  (state) => ipcRenderer.invoke('player:saveState', state),
    saveQueue:  (queue) => ipcRenderer.invoke('player:saveQueue', queue),
  },

  // Appearance
  appearance: {
    chooseWallpaper: (kind)      => ipcRenderer.invoke('appearance:chooseWallpaper', kind),
    setWallpaper:    (wallpaper) => ipcRenderer.invoke('appearance:setWallpaper', wallpaper),
  },

  // Dialog
  dialog: {
    openFolder: () => ipcRenderer.invoke('dialog:openFolder'),
  },

  // Auto-updater
  updater: {
    check:    ()  => ipcRenderer.invoke('update:check'),
    download: ()  => ipcRenderer.invoke('update:download'),
    install:  ()  => ipcRenderer.invoke('update:install'),
    onAvailable: (cb) => {
      const h = (_, info) => cb(info)
      ipcRenderer.on('update:available', h)
      return () => ipcRenderer.removeListener('update:available', h)
    },
    onProgress: (cb) => {
      const h = (_, p) => cb(p)
      ipcRenderer.on('update:progress', h)
      return () => ipcRenderer.removeListener('update:progress', h)
    },
    onDownloaded: (cb) => {
      const h = (_, info) => cb(info)
      ipcRenderer.on('update:downloaded', h)
      return () => ipcRenderer.removeListener('update:downloaded', h)
    },
    onError: (cb) => {
      const h = (_, msg) => cb(msg)
      ipcRenderer.on('update:error', h)
      return () => ipcRenderer.removeListener('update:error', h)
    },
  },
})
