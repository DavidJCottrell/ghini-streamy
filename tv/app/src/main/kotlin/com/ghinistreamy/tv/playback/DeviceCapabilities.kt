@file:androidx.annotation.OptIn(UnstableApi::class)

package com.ghinistreamy.tv.playback

import android.content.Context
import android.hardware.display.DisplayManager
import android.media.MediaCodecInfo.CodecProfileLevel
import android.media.MediaCodecList
import android.view.Display
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.audio.AudioCapabilities
import com.ghinistreamy.tv.data.Capabilities

/** What this TV reports it can do. Kept apart from the decisions below so that those can be tested. */
data class DeviceReport(
    val decoders: Set<String>,
    val passthrough: Set<String>,
    val displayHdrTypes: Set<Int>,
    val decodes4k: Boolean,
    val decodesTenBitH264: Boolean,
)

private val VIDEO_CODECS = mapOf(
    "h264" to MimeTypes.VIDEO_H264,
    "hevc" to MimeTypes.VIDEO_H265,
    "av1" to MimeTypes.VIDEO_AV1,
    "vp9" to MimeTypes.VIDEO_VP9,
    "mpeg2video" to MimeTypes.VIDEO_MPEG2,
)

private val AUDIO_CODECS = mapOf(
    "aac" to MimeTypes.AUDIO_AAC,
    "mp3" to MimeTypes.AUDIO_MPEG,
    "ac3" to MimeTypes.AUDIO_AC3,
    "eac3" to MimeTypes.AUDIO_E_AC3,
    "flac" to MimeTypes.AUDIO_FLAC,
    "opus" to MimeTypes.AUDIO_OPUS,
    "dts" to MimeTypes.AUDIO_DTS,
    "truehd" to MimeTypes.AUDIO_TRUEHD,
)

private val PASSTHROUGH_ENCODINGS = mapOf(
    MimeTypes.AUDIO_AC3 to C.ENCODING_AC3,
    MimeTypes.AUDIO_E_AC3 to C.ENCODING_E_AC3,
    MimeTypes.AUDIO_DTS to C.ENCODING_DTS,
    MimeTypes.AUDIO_TRUEHD to C.ENCODING_DOLBY_TRUEHD,
)

fun readDevice(context: Context): DeviceReport {
    val decoders = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter { !it.isEncoder }
    val types = decoders.flatMap { info -> info.supportedTypes.map { it.lowercase() to info } }

    // A software decoder claims 4K but cannot keep up with it, so only the TV's video chip counts.
    val decodes4k = types.any { (type, info) ->
        type == MimeTypes.VIDEO_H265 && info.isHardwareAccelerated &&
            info.getCapabilitiesForType(type).videoCapabilities?.isSizeSupported(3840, 2160) == true
    }
    val tenBitH264 = types.any { (type, info) ->
        type == MimeTypes.VIDEO_H264 &&
            info.getCapabilitiesForType(type).profileLevels.any { it.profile == CodecProfileLevel.AVCProfileHigh10 }
    }
    val audio = AudioCapabilities.getCapabilities(context, AudioAttributes.DEFAULT, null)

    return DeviceReport(
        decoders = types.map { it.first }.toSet(),
        passthrough = PASSTHROUGH_ENCODINGS.filterValues(audio::supportsEncoding).keys,
        displayHdrTypes = hdrTypes(context),
        decodes4k = decodes4k,
        decodesTenBitH264 = tenBitH264,
    )
}

@Suppress("DEPRECATION") // The replacement needs Android 14.
private fun hdrTypes(context: Context): Set<Int> {
    val display = context.getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)
    return display?.hdrCapabilities?.supportedHdrTypes?.toSet().orEmpty()
}

fun DeviceReport.toCapabilities() = Capabilities(
    containers = listOf("mp4", "mkv", "webm", "ts"),
    videoCodecs = VIDEO_CODECS.filterValues { it in decoders }.keys.toList(),
    audioCodecs = AUDIO_CODECS.filterValues { it in decoders || it in passthrough }.keys.toList(),
    hdr = buildList {
        if (Display.HdrCapabilities.HDR_TYPE_HDR10 in displayHdrTypes ||
            Display.HdrCapabilities.HDR_TYPE_HDR10_PLUS in displayHdrTypes
        ) {
            add("hdr10")
        }
        if (Display.HdrCapabilities.HDR_TYPE_HLG in displayHdrTypes) add("hlg")
        if (Display.HdrCapabilities.HDR_TYPE_DOLBY_VISION in displayHdrTypes && MimeTypes.VIDEO_DOLBY_VISION in decoders) {
            add("dolby-vision")
        }
    },
    tenBitH264 = decodesTenBitH264,
    maxHeight = if (decodes4k) null else 1080,
    // Android mixes these down to whatever speakers there are.
    maxAudioChannels = 8,
    switchesTracks = true,
    imageSubtitles = true,
)

/** What practically every device can play. Asked for when the film failed to play as it is. */
val SAFE_CAPABILITIES = Capabilities(
    containers = listOf("mp4"),
    videoCodecs = listOf("h264"),
    audioCodecs = listOf("aac"),
    hdr = emptyList(),
    maxHeight = 1080,
    maxAudioChannels = 2,
)
