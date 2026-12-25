package com.ghinistreamy.tv

import androidx.media3.common.MimeTypes
import com.ghinistreamy.tv.playback.DeviceReport
import com.ghinistreamy.tv.playback.PlayerTrack
import com.ghinistreamy.tv.playback.findTrack
import com.ghinistreamy.tv.playback.sameLanguage
import com.ghinistreamy.tv.playback.toCapabilities
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaybackTest {
    private val tracks = listOf("en", "fr", "en").mapIndexed { index, language -> PlayerTrack(index, language, null) }

    @Test
    fun `tracks are matched by their place in the file`() {
        assertEquals(2, findTrack(tracks, position = 2, language = "eng", fileTrackCount = 3)?.index)
    }

    @Test
    fun `when the player skipped a track, only an unmistakable language will do`() {
        assertEquals(1, findTrack(tracks, position = 3, language = "fre", fileTrackCount = 4)?.index)
        assertNull(findTrack(tracks, position = 3, language = "eng", fileTrackCount = 4))
    }

    @Test
    fun `a separate file is not looked for inside the film`() {
        assertNull(findTrack(tracks, position = null, language = "eng", fileTrackCount = 3))
    }

    @Test
    fun `languages match however they are written`() {
        assertTrue(sameLanguage("en-GB", "eng"))
        assertTrue(sameLanguage("de", "ger"))
        assertFalse(sameLanguage("en", "fra"))
        assertFalse(sameLanguage(null, null))
    }

    @Test
    fun `Dolby Vision needs both a screen and a decoder`() {
        val screenOnly = DeviceReport(setOf(MimeTypes.VIDEO_H265), emptySet(), setOf(1, 2), true, false)
        assertEquals(listOf("hdr10"), screenOnly.toCapabilities().hdr)
        val both = screenOnly.copy(decoders = setOf(MimeTypes.VIDEO_H265, MimeTypes.VIDEO_DOLBY_VISION))
        assertEquals(listOf("hdr10", "dolby-vision"), both.toCapabilities().hdr)
    }

    @Test
    fun `sound the TV can only pass on still counts as playable`() {
        val tv = DeviceReport(setOf(MimeTypes.AUDIO_AAC), setOf(MimeTypes.AUDIO_TRUEHD), emptySet(), false, false)
        assertEquals(listOf("aac", "truehd"), tv.toCapabilities().audioCodecs)
        assertEquals(1080, tv.toCapabilities().maxHeight)
    }
}
