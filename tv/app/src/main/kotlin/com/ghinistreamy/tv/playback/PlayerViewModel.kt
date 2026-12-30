@file:androidx.annotation.OptIn(UnstableApi::class)

package com.ghinistreamy.tv.playback

import android.app.Application
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.net.toUri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DecoderReuseEvaluation
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaSession
import com.ghinistreamy.tv.App
import com.ghinistreamy.tv.data.ApiException
import com.ghinistreamy.tv.data.Capabilities
import com.ghinistreamy.tv.data.Playback
import com.ghinistreamy.tv.data.PlaybackProgressRequest
import com.ghinistreamy.tv.data.StartPlaybackRequest
import com.ghinistreamy.tv.data.SubtitleTrack
import com.ghinistreamy.tv.data.Track
import com.ghinistreamy.tv.data.WarningMarks
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

enum class Phase { Loading, Playing, Ended, Failed }

/** What the screen shows. The position is separate because it changes all the time. */
data class PlayerState(
    val phase: Phase = Phase.Loading,
    val heading: String = "",
    val subheading: String? = null,
    val playing: Boolean = false,
    /** Paused by a person, and not only waiting for the next part of the film. */
    val paused: Boolean = false,
    val buffering: Boolean = true,
    val audioTracks: List<Track> = emptyList(),
    val audioTrackId: String? = null,
    val subtitleTracks: List<SubtitleTrack> = emptyList(),
    val subtitleTrackId: String? = null,
    val nextEpisodeId: String? = null,
    val error: String? = null,
)

/** What to photograph when a film does not play properly. */
data class PlaybackDetails(
    val method: String = "",
    val reasons: List<String> = emptyList(),
    val video: String = "",
    val videoDecoder: String = "",
    val audio: String = "",
    /** Empty when the sound goes to the speakers undecoded. */
    val audioDecoder: String = "",
    val droppedFrames: Int = 0,
    val problems: List<String> = emptyList(),
)

class PlayerViewModel(app: Application) : AndroidViewModel(app) {
    private val services = (app as App).services
    private val api = services.api

    val device: DeviceReport = readDevice(app)

    var state by mutableStateOf(PlayerState())
        private set
    var details by mutableStateOf(PlaybackDetails())
        private set
    var positionMs by mutableStateOf(0L)
        private set
    var durationMs by mutableStateOf(0L)
        private set
    /** Null until they have been checked. */
    var warnings by mutableStateOf<WarningMarks?>(null)
        private set
    private var checking: Job? = null

    val player: ExoPlayer = ExoPlayer.Builder(app)
        .setRenderersFactory(DefaultRenderersFactory(app).setEnableDecoderFallback(true))
        .setMediaSourceFactory(DefaultMediaSourceFactory(OkHttpDataSource.Factory(services.mediaHttp)))
        .setAudioAttributes(
            AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(),
            /* handleAudioFocus= */ true,
        )
        .setHandleAudioBecomingNoisy(true)
        .build()

    /** Lets the remote's own play and pause keys, and the Google Assistant, control the film. */
    private val mediaSession = MediaSession.Builder(app, player).build()

    private var itemId: String? = null
    private var playback: Playback? = null
    private var capabilities: Capabilities = device.toCapabilities()
    private var tracksApplied = false
    private var restarts = 0
    private var suspended = false
    private var suspendedAt: Double? = null
    private var starting: Job? = null
    private var seeking: Job? = null

    init {
        player.addListener(Listener())
        player.addAnalyticsListener(DetailsListener())
        viewModelScope.launch {
            var lastReport = SystemClock.elapsedRealtime()
            while (isActive) {
                delay(500)
                readPosition()
                if (SystemClock.elapsedRealtime() - lastReport >= REPORT_EVERY_MS) {
                    lastReport = SystemClock.elapsedRealtime()
                    report()
                }
            }
        }
    }

    /** Starts a film or an episode. Without [startSeconds] it carries on where this person stopped. */
    fun open(id: String, startSeconds: Double?) {
        if (itemId == id) return
        itemId = id
        capabilities = device.toCapabilities()
        restarts = 0
        details = PlaybackDetails()
        state = PlayerState()
        loadHeading(id)
        loadWarnings(id)
        begin(startSeconds)
    }

    fun playNext() {
        val next = state.nextEpisodeId ?: return
        finish()
        open(next, startSeconds = null)
    }

    fun togglePlaying() {
        if (state.phase != Phase.Playing) return
        player.playWhenReady = !player.playWhenReady
    }

    fun setPlaying(playing: Boolean) {
        if (state.phase == Phase.Playing) player.playWhenReady = playing
    }

    fun seekBy(deltaMs: Long) {
        if (state.phase != Phase.Playing) return
        val end = if (durationMs > 0) durationMs - 1_000 else Long.MAX_VALUE
        positionMs = (positionMs + deltaMs).coerceIn(0L, maxOf(0L, end))
        // A held button asks many times a second, and each jump can make the server start converting again.
        seeking?.cancel()
        seeking = viewModelScope.launch {
            delay(SEEK_AFTER_MS)
            player.seekTo(positionMs)
            seeking = null
        }
    }

    fun chooseAudio(track: Track) {
        if (track.id == state.audioTrackId) return
        state = state.copy(audioTrackId = track.id)
        if (playback?.method == "direct" && selectAudioInFile(track)) return
        begin(currentSeconds())
    }

    /** Null turns subtitles off. */
    fun chooseSubtitles(track: SubtitleTrack?) {
        if (track?.id == state.subtitleTrackId) return
        state = state.copy(subtitleTrackId = track?.id)
        val drawnByServer = playback?.subtitleDelivery == "burned-in"
        if (!drawnByServer && showSubtitles(track)) return
        begin(currentSeconds())
    }

    fun retry() {
        restarts = 0
        begin(currentSeconds().takeIf { it > 0 })
    }

    /** The TV has gone to another app, which may need the video chip. */
    fun leaveScreen() {
        if (itemId == null || state.phase == Phase.Ended) return
        // At zero nothing had started yet, so let the server decide again.
        suspendedAt = currentSeconds().takeIf { it > 0 }
        finish()
        suspended = true
    }

    fun returnToScreen() {
        if (!suspended) return
        suspended = false
        begin(suspendedAt, playing = false)
    }

    private fun loadHeading(id: String) {
        viewModelScope.launch {
            // The film can play without its name, so a failure here is not worth interrupting for.
            val movie = runCatching { api.movie(id) }.getOrNull()
            if (movie != null) {
                if (itemId == id) state = state.copy(heading = movie.title, subheading = movie.year?.toString())
                return@launch
            }
            val episode = runCatching { api.episode(id) }.getOrNull() ?: return@launch
            if (itemId != id) return@launch
            state = state.copy(
                heading = episode.showTitle,
                subheading = "S${episode.seasonNumber} E${episode.episodeNumber}  ${episode.title}",
                nextEpisodeId = episode.nextEpisodeId,
            )
        }
    }

    /** Apart from the film, which must not wait for this. Asks again while something could not be checked. */
    private fun loadWarnings(id: String) {
        checking?.cancel()
        warnings = null
        checking = viewModelScope.launch {
            while (true) {
                val answer = try {
                    api.warningMarks(id)
                } catch (error: ApiException) {
                    WarningMarks("unavailable", emptyList(), emptyList())
                }
                // A failed second try must not take away the markers that the first one found.
                if (answer.state != "unavailable" || answer.marks.size >= (warnings?.marks?.size ?: 0)) {
                    warnings = answer
                }
                if (answer.state != "unavailable") return@launch
                delay(WARNINGS_AGAIN_MS)
            }
        }
    }

    private fun begin(startSeconds: Double?, playing: Boolean = player.playWhenReady || playback == null) {
        val id = itemId ?: return
        val old = playback
        val oldPosition = currentSeconds()
        starting?.cancel()
        playback = null
        player.stop()
        state = state.copy(phase = Phase.Loading, buffering = true, error = null)
        starting = viewModelScope.launch {
            if (old != null) stopOnServer(old, oldPosition)
            try {
                val request = StartPlaybackRequest(
                    itemId = id,
                    audioTrackId = state.audioTrackId,
                    subtitleTrackId = state.subtitleTrackId,
                    startSeconds = startSeconds,
                    capabilities = capabilities,
                )
                play(startOnServer(request), playing)
            } catch (error: ApiException) {
                fail(error.message)
            }
        }
    }

    /** If the person leaves before the answer comes, the server still has to be told to stop. */
    private suspend fun startOnServer(request: StartPlaybackRequest): Playback {
        val answer = services.background.async { api.startPlayback(request) }
        try {
            return answer.await()
        } catch (cancelled: CancellationException) {
            services.background.launch {
                runCatching { answer.await() }.onSuccess { stopOnServer(it, it.startSeconds) }
            }
            throw cancelled
        }
    }

    private fun play(started: Playback, playing: Boolean) {
        playback = started
        tracksApplied = false
        seeking?.cancel()
        seeking = null
        durationMs = (started.durationSeconds * 1000).toLong()
        positionMs = (started.startSeconds * 1000).toLong()
        state = state.copy(
            phase = Phase.Playing,
            paused = !playing,
            audioTracks = started.audioTracks,
            audioTrackId = started.audioTrackId,
            subtitleTracks = started.subtitleTracks,
            subtitleTrackId = started.subtitleTrackId,
        )
        details = details.copy(method = started.method, reasons = started.reasons, audioDecoder = "", droppedFrames = 0)

        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .clearOverrides()
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
            .build()
        player.setMediaItem(mediaItem(started), positionMs)
        player.playWhenReady = playing
        player.prepare()
    }

    private fun mediaItem(started: Playback): MediaItem {
        val isHls = started.mimeType == MimeTypes.APPLICATION_M3U8 || started.mimeType == "application/vnd.apple.mpegurl"
        // An HLS playlist already lists the subtitles, and an original file already contains its own.
        val separate = if (isHls) emptyList() else started.subtitleTracks.filter { it.position == null && it.url != null }
        return MediaItem.Builder()
            .setUri(api.absolute(started.url))
            .setMimeType(if (isHls) MimeTypes.APPLICATION_M3U8 else null)
            .setMediaMetadata(
                MediaMetadata.Builder().setTitle(state.heading).setSubtitle(state.subheading).build(),
            )
            .setSubtitleConfigurations(
                separate.map {
                    MediaItem.SubtitleConfiguration.Builder(api.absolute(it.url.orEmpty()).toUri())
                        .setId(SEPARATE + it.id)
                        .setMimeType(MimeTypes.TEXT_VTT)
                        .setLanguage(it.language)
                        .setLabel(it.label)
                        .build()
                },
            )
            .build()
    }

    /** The player only knows what is in the file once it has opened it. */
    private fun applyTracks() {
        val current = playback ?: return
        if (tracksApplied || player.currentTracks.isEmpty) return
        tracksApplied = true
        if (current.method == "direct") {
            state.audioTracks.find { it.id == state.audioTrackId }?.let(::selectAudioInFile)
        }
        if (current.subtitleDelivery == "burned-in") return
        val wanted = state.subtitleTracks.find { it.id == state.subtitleTrackId } ?: return
        if (!showSubtitles(wanted)) note("Could not find the subtitles \"${wanted.label}\" in the film")
    }

    private fun selectAudioInFile(track: Track): Boolean {
        val groups = groups(C.TRACK_TYPE_AUDIO)
        val inFile = state.audioTracks.count { it.position != null }
        val match = findTrack(groups.asPlayerTracks(), track.position, track.language, inFile) ?: return false
        select(groups[match.index])
        return true
    }

    /** False when the player has no such track and the server has to help. */
    private fun showSubtitles(track: SubtitleTrack?): Boolean {
        if (track == null) {
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                .build()
            return true
        }
        val groups = groups(C.TRACK_TYPE_TEXT)
        val group = if (playback?.method == "direct") {
            val (separate, inside) = groups.partition { it.format().id.orEmpty().contains(SEPARATE) }
            if (track.position == null) {
                separate.find { it.format().id.orEmpty().endsWith(SEPARATE + track.id) }
            } else {
                val inFile = state.subtitleTracks.count { it.position != null }
                findTrack(inside.asPlayerTracks(), track.position, track.language, inFile)?.let { inside[it.index] }
            }
        } else {
            // HLS names its tracks, and the server uses the same names in both places.
            groups.find { it.format().label == track.label }
                ?: groups.singleOrNull { sameLanguage(it.format().language, track.language) }
        } ?: return false
        select(group)
        return true
    }

    private fun select(group: Tracks.Group) {
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setTrackTypeDisabled(group.type, false)
            .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, 0))
            .build()
    }

    private fun groups(type: Int) = player.currentTracks.groups.filter { it.type == type }

    private fun Tracks.Group.format(): Format = getTrackFormat(0)

    private fun List<Tracks.Group>.asPlayerTracks() =
        mapIndexed { index, group -> PlayerTrack(index, group.format().language, group.format().id) }

    private fun handle(error: PlaybackException) {
        val at = currentSeconds()
        note("${error.errorCodeName}: ${error.cause?.message ?: error.message}")
        val status = generateSequence<Throwable>(error) { it.cause }
            .filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()?.responseCode
        val isNetwork = error.errorCode in 2000..2999
        restarts++
        when {
            restarts > MAX_RESTARTS -> fail("This won't play. ${error.errorCodeName}")
            // The server ended the playback, for example because the TV slept.
            status == 404 -> begin(at)
            isNetwork -> fail("Lost the connection to the server.")
            // The TV could not play the film as it is, so ask the server for something simpler.
            else -> {
                capabilities = SAFE_CAPABILITIES
                begin(at)
            }
        }
    }

    private fun fail(message: String) {
        state = state.copy(phase = Phase.Failed, error = message, buffering = false)
    }

    private fun note(problem: String) {
        details = details.copy(problems = (details.problems + problem).takeLast(4))
    }

    private fun readPosition() {
        if (state.phase != Phase.Playing || playback == null || seeking != null) return
        positionMs = player.currentPosition
        if (player.duration > 0) durationMs = player.duration
    }

    private fun currentSeconds(): Double =
        (if (playback != null && seeking == null) player.currentPosition else positionMs).coerceAtLeast(0) / 1000.0

    private fun report() {
        val current = playback ?: return
        if (state.phase != Phase.Playing) return
        val progress = PlaybackProgressRequest(currentSeconds(), paused = !player.playWhenReady)
        viewModelScope.launch {
            // The next report says the same and more, so a lost one does not matter.
            runCatching { api.reportProgress(current.id, progress) }
        }
    }

    /** Saves the position and lets the server clear up. */
    private fun finish() {
        starting?.cancel()
        val current = playback ?: return
        val at = currentSeconds()
        seeking?.cancel()
        seeking = null
        playback = null
        player.stop()
        services.background.launch { stopOnServer(current, at) }
    }

    private suspend fun stopOnServer(old: Playback, seconds: Double) {
        runCatching { api.stopPlayback(old.id, PlaybackProgressRequest(seconds, paused = true)) }
    }

    override fun onCleared() {
        finish()
        mediaSession.release()
        player.release()
    }

    private inner class Listener : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            state = state.copy(playing = isPlaying)
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            state = state.copy(paused = !playWhenReady)
            report()
        }

        override fun onPositionDiscontinuity(
            oldPosition: Player.PositionInfo,
            newPosition: Player.PositionInfo,
            reason: Int,
        ) {
            if (reason == Player.DISCONTINUITY_REASON_SEEK) report()
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            state = state.copy(buffering = playbackState == Player.STATE_BUFFERING)
            if (playbackState != Player.STATE_ENDED || playback == null) return
            finish()
            state = state.copy(phase = Phase.Ended)
        }

        override fun onTracksChanged(tracks: Tracks) = applyTracks()

        override fun onPlayerError(error: PlaybackException) = handle(error)
    }

    private inner class DetailsListener : AnalyticsListener {
        override fun onVideoInputFormatChanged(
            eventTime: AnalyticsListener.EventTime,
            format: Format,
            decoderReuseEvaluation: DecoderReuseEvaluation?,
        ) {
            details = details.copy(video = describeVideo(format))
        }

        override fun onAudioInputFormatChanged(
            eventTime: AnalyticsListener.EventTime,
            format: Format,
            decoderReuseEvaluation: DecoderReuseEvaluation?,
        ) {
            details = details.copy(audio = describeAudio(format))
        }

        override fun onVideoDecoderInitialized(
            eventTime: AnalyticsListener.EventTime,
            decoderName: String,
            initializedTimestampMs: Long,
            initializationDurationMs: Long,
        ) {
            details = details.copy(videoDecoder = decoderName)
        }

        override fun onAudioDecoderInitialized(
            eventTime: AnalyticsListener.EventTime,
            decoderName: String,
            initializedTimestampMs: Long,
            initializationDurationMs: Long,
        ) {
            details = details.copy(audioDecoder = decoderName)
        }

        override fun onDroppedVideoFrames(eventTime: AnalyticsListener.EventTime, droppedFrames: Int, elapsedMs: Long) {
            details = details.copy(droppedFrames = details.droppedFrames + droppedFrames)
        }
    }

    private companion object {
        const val REPORT_EVERY_MS = 10_000L
        const val SEEK_AFTER_MS = 350L
        const val MAX_RESTARTS = 3
        const val WARNINGS_AGAIN_MS = 15_000L
        const val SEPARATE = "separate-"
    }
}

private fun describeVideo(format: Format): String {
    val hdr = when {
        format.sampleMimeType == MimeTypes.VIDEO_DOLBY_VISION -> "Dolby Vision"
        format.colorInfo?.colorTransfer == C.COLOR_TRANSFER_ST2084 -> "HDR10 or HDR10+"
        format.colorInfo?.colorTransfer == C.COLOR_TRANSFER_HLG -> "HLG"
        else -> "not HDR"
    }
    val rate = if (format.frameRate > 0) ", %.3f frames a second".format(format.frameRate) else ""
    val codec = listOfNotNull(format.sampleMimeType?.substringAfter('/'), format.codecs).joinToString(" ")
    return "${format.width}x${format.height}, $hdr, $codec$rate"
}

private fun describeAudio(format: Format): String =
    "${format.sampleMimeType?.substringAfter('/')}, ${format.channelCount} channels, ${format.sampleRate} Hz"
