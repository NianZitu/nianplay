package com.nianplay.nativeplayer

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.mp3.Mp3Extractor
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/**
 * Owns the ExoPlayer and its MediaSession. Media3 shows the playback notification (also on the
 * lock screen and in quick settings), keeps the service in the foreground while music plays, and
 * handles headset buttons / Bluetooth / "audio becoming noisy" (pauses when headphones unplug).
 *
 * The queue lives in the player itself: the JS side sends the current song + the next ones
 * (NianNativePlayerPlugin), and ExoPlayer advances on its own — also while the WebView's
 * JavaScript is paused in the background. Per-song volume (LUFS gain × app volume) and the
 * song's cut segments are applied here, from each item's extras.
 */
@OptIn(UnstableApi::class)
class NianPlaybackService : MediaSessionService() {
    private var session: MediaSession? = null
    private val handler = Handler(Looper.getMainLooper())

    // Skips the current song's cut segments: checked 4×/s, and exactly when the next cut starts
    private val cutChecker = object : Runnable {
        override fun run() {
            handler.removeCallbacks(this)
            handler.postDelayed(this, skipCut())
        }
    }

    /** Jumps over the cut being played, if any. Returns how long to wait (ms) for the next check. */
    private fun skipCut(): Long {
        val p = session?.player
        if (p == null || !p.isPlaying) return CUT_CHECK_MS
        val extras = p.currentMediaItem?.mediaMetadata?.extras
        val starts = extras?.getDoubleArray(EXTRA_CUT_STARTS) ?: return CUT_CHECK_MS
        val ends = extras.getDoubleArray(EXTRA_CUT_ENDS) ?: return CUT_CHECK_MS
        val pos = p.currentPosition
        var wait = CUT_CHECK_MS
        for (i in 0 until minOf(starts.size, ends.size)) {
            val start = (starts[i] * 1000).toLong()
            var end = (ends[i] * 1000).toLong()
            // A cut ending less than 1 s before the end goes to the end (same rule as PlayerContext)
            if (p.duration != C.TIME_UNSET && p.duration - end < 1000) end = p.duration
            if (pos in start until end) {
                p.seekTo(end)
                return CUT_CHECK_MS
            }
            if (start > pos) wait = minOf(wait, start - pos)
        }
        return wait.coerceAtLeast(5)
    }

    override fun onCreate() {
        super.onCreate()
        val player = ExoPlayer.Builder(this, mediaSourceFactory(this))
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                    .build(),
                /* handleAudioFocus = */ true
            )
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build()

        player.addListener(object : Player.Listener {
            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                val volume = mediaItem?.mediaMetadata?.extras?.getFloat(EXTRA_VOLUME, 1f) ?: 1f
                player.volume = volume.coerceIn(0f, 1f)
            }

            // Right when a song starts (or after a seek), so a cut at the beginning is not heard
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (isPlaying) cutChecker.run()
            }
        })

        val builder = MediaSession.Builder(this, player)
        packageManager.getLaunchIntentForPackage(packageName)?.let { launch ->
            val pending = PendingIntent.getActivity(
                this, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            builder.setSessionActivity(pending)
        }
        val s = builder.build()
        session = s
        addSession(s)
        handler.post(cutChecker)

        instance = this
        val queued = waiting.toList()
        waiting.clear()
        queued.forEach { it(player) }
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

    // App swiped away from the recents: keep playing if music is on, otherwise end the service
    override fun onTaskRemoved(rootIntent: Intent?) {
        val p = session?.player
        if (p == null || !p.playWhenReady || p.mediaItemCount == 0) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        session?.let {
            it.player.release()
            it.release()
        }
        session = null
        instance = null
        super.onDestroy()
    }

    val exoPlayer: ExoPlayer? get() = session?.player as? ExoPlayer

    companion object {
        const val EXTRA_VOLUME = "nian.volume"
        const val EXTRA_CUT_STARTS = "nian.cutStarts"
        const val EXTRA_CUT_ENDS = "nian.cutEnds"
        private const val CUT_CHECK_MS = 250L

        /**
         * VBR .mp3 files (every song downloaded on the PC) only have a rough 100-point table for
         * seeking: the audio lands seconds away from the position shown, and cuts skip the wrong
         * part. With this flag the player indexes the file as it reads it, so seeks are exact.
         */
        @OptIn(UnstableApi::class)
        fun mediaSourceFactory(context: Context) = DefaultMediaSourceFactory(
            context,
            DefaultExtractorsFactory().setMp3ExtractorFlags(Mp3Extractor.FLAG_ENABLE_INDEX_SEEKING)
        )

        @Volatile var instance: NianPlaybackService? = null
        private val waiting = mutableListOf<(ExoPlayer) -> Unit>()

        /** Runs [fn] on the main thread with the player, starting the service first if needed. */
        fun withPlayer(context: Context, fn: (ExoPlayer) -> Unit) {
            Handler(Looper.getMainLooper()).post {
                val p = instance?.exoPlayer
                if (p != null) {
                    fn(p)
                } else {
                    waiting.add(fn)
                    context.startService(Intent(context, NianPlaybackService::class.java))
                }
            }
        }
    }
}
