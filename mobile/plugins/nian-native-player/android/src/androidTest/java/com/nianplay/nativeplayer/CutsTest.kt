package com.nianplay.nativeplayer

import android.content.Context
import android.os.Bundle
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.audio.TeeAudioProcessor
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.MediaSource
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs

/**
 * Cuts must happen at the right moment of the AUDIO. sweep.mp3 (made by mobile/ci/make-sweep.sh) is a
 * VBR file whose tone tells the position: frequency = 300 + 5·t. Runs on the CI emulator.
 */
@OptIn(UnstableApi::class)
@RunWith(AndroidJUnit4::class)
class CutsTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context: Context = instrumentation.targetContext
    private val file: File by lazy {
        File(context.cacheDir, "sweep.mp3").also { out ->
            instrumentation.context.assets.open("sweep.mp3").use { i -> out.outputStream().use { i.copyTo(it) } }
        }
    }

    private fun <T> onMain(fn: () -> T): T {
        var result: Result<T>? = null
        instrumentation.runOnMainSync { result = runCatching(fn) }
        return result!!.getOrThrow()
    }

    /** Position really heard when playback starts at [at] seconds, minus the position asked for */
    private fun seekError(factory: MediaSource.Factory, at: Double): Double {
        val pcm = ByteArrayOutputStream()
        var rate = 0
        var channels = 0
        val tap = TeeAudioProcessor(object : TeeAudioProcessor.AudioBufferSink {
            override fun flush(sampleRateHz: Int, channelCount: Int, encoding: Int) = synchronized(pcm) {
                pcm.reset(); rate = sampleRateHz; channels = channelCount
            }
            override fun handleBuffer(buffer: ByteBuffer) = synchronized(pcm) {
                val bytes = ByteArray(buffer.remaining())
                buffer.get(bytes)
                pcm.write(bytes)
            }
        })
        val renderers = object : DefaultRenderersFactory(context) {
            override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioTrackPlaybackParams: Boolean): AudioSink =
                DefaultAudioSink.Builder(context).setAudioProcessors(arrayOf(tap)).build()
        }
        val player = onMain {
            ExoPlayer.Builder(context, renderers, factory).build().apply {
                setMediaItem(MediaItem.fromUri(file.toURI().toString()), (at * 1000).toLong())
                prepare()
                play()
            }
        }
        try {
            val limit = System.currentTimeMillis() + 20_000
            while (System.currentTimeMillis() < limit) {
                Thread.sleep(50)
                synchronized(pcm) {
                    if (rate == 0 || pcm.size() < rate * channels * 2 * 7 / 10) return@synchronized null
                    val samples = ByteBuffer.wrap(pcm.toByteArray()).order(ByteOrder.nativeOrder()).asShortBuffer()
                    fun measure(from: Int, to: Int): Double {
                        var first = -1; var last = -1; var crossings = 0
                        for (i in from + 1 until to) {
                            if (samples[(i - 1) * channels] < 0 && samples[i * channels] >= 0) {
                                if (first < 0) first = i else crossings++
                                last = i
                            }
                        }
                        val frequency = crossings.toDouble() * rate / (last - first)
                        return (frequency - 300) / 5 - (first + last) / 2.0 / rate - at
                    }
                    // The first moments after a seek are not clean (an MP3 frame needs data of the ones
                    // before it), and a single wave counted wrong means 0.5 s: measure after them
                    Log.i("NianCuts", "  at %.0f s: with the first moments %.2f, without %.2f"
                        .format(at, measure(0, rate * 4 / 10), measure(rate * 15 / 100, rate * 65 / 100)))
                    measure(rate * 15 / 100, rate * 65 / 100)
                }?.let { return it }
            }
            throw AssertionError("no audio at $at s")
        } finally {
            onMain { player.release() }
        }
    }

    @Test
    fun seeksLandOnTheRightPlace() {
        val errors = mutableListOf<Double>()
        for (at in listOf(63.0, 120.0, 250.0, 650.0, 800.0)) {
            val before = seekError(DefaultMediaSourceFactory(context), at)
            val now = seekError(NianPlaybackService.mediaSourceFactory(context), at)
            errors += now
            Log.i("NianCuts", "seek %.0f s: default player off by %.2f s, NianPlay off by %.2f s".format(at, before, now))
        }
        assertTrue("seek errors: $errors", errors.all { abs(it) < 0.3 })
    }

    @Test
    fun serviceSkipsTheCutsAtTheirExactStart() {
        val extras = Bundle()
        extras.putFloat(NianPlaybackService.EXTRA_VOLUME, 1f)
        extras.putDoubleArray(NianPlaybackService.EXTRA_CUT_STARTS, doubleArrayOf(0.0, 120.0, 890.0))
        extras.putDoubleArray(NianPlaybackService.EXTRA_CUT_ENDS, doubleArrayOf(63.0, 650.0, 899.4))
        val item = MediaItem.Builder().setMediaId("t").setUri(file.toURI().toString())
            .setMediaMetadata(MediaMetadata.Builder().setExtras(extras).build()).build()
        var ready: ExoPlayer? = null
        NianPlaybackService.withPlayer(context) { p ->
            p.setMediaItem(item); p.prepare(); p.play(); ready = p
        }
        val startLimit = System.currentTimeMillis() + 20_000
        while (ready == null && System.currentTimeMillis() < startLimit) Thread.sleep(50)
        val p = ready ?: throw AssertionError("the service did not start")

        /** Plays until the position passes [target]; returns (last position before the jump, first after it) */
        fun jump(target: Double): Pair<Double, Double> {
            var last = -1.0
            val limit = System.currentTimeMillis() + 20_000
            while (System.currentTimeMillis() < limit) {
                val pos = onMain { p.currentPosition / 1000.0 }
                if (pos >= target) return last to pos
                last = pos
                Thread.sleep(5)
            }
            throw AssertionError("never reached $target s (stopped at $last)")
        }

        val start = jump(63.0)
        onMain { p.seekTo(118_000) }
        val middle = jump(650.0)
        onMain { p.seekTo(888_000) }
        val limit = System.currentTimeMillis() + 20_000
        while (onMain { p.playbackState } != Player.STATE_ENDED && System.currentTimeMillis() < limit) Thread.sleep(20)
        val ended = onMain { p.playbackState } == Player.STATE_ENDED
        Log.i("NianCuts", "cut 0-63: $start; cut 120-650: $middle; cut to the end: ended=$ended")
        onMain { p.stop() }
        assertTrue("start $start", start.second < 63.5)
        assertTrue("middle $middle", middle.first in 119.7..120.15 && middle.second < 650.5)
        assertTrue("the last cut should end the song", ended)
    }
}
