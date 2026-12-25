package com.ghinistreamy.tv.playback

import java.util.Locale

/** A track the player found by itself, inside the film or next to it. */
data class PlayerTrack(val index: Int, val language: String?, val id: String?)

/**
 * Finds the server's track among the player's.
 *
 * [position] is the server's count of where the track sits in the file. The player skips tracks it cannot
 * read, so its own count can differ. When it does, the language decides, and only if one track has it.
 */
fun findTrack(tracks: List<PlayerTrack>, position: Int?, language: String?, fileTrackCount: Int): PlayerTrack? {
    if (position == null) return null
    if (tracks.size == fileTrackCount) return tracks.getOrNull(position)
    if (language == null) return null
    return tracks.singleOrNull { sameLanguage(it.language, language) }
}

/** Files say `eng` where the player says `en`. */
fun sameLanguage(a: String?, b: String?): Boolean {
    if (a == null || b == null) return false
    return threeLetters(a) == threeLetters(b)
}

private val BIBLIOGRAPHIC = mapOf(
    "alb" to "sqi", "arm" to "hye", "baq" to "eus", "bur" to "mya", "chi" to "zho", "cze" to "ces",
    "dut" to "nld", "fre" to "fra", "geo" to "kat", "ger" to "deu", "gre" to "ell", "ice" to "isl",
    "mac" to "mkd", "mao" to "mri", "may" to "msa", "per" to "fas", "rum" to "ron", "slo" to "slk",
    "tib" to "bod", "wel" to "cym",
)

private fun threeLetters(language: String): String {
    val base = language.lowercase(Locale.ROOT).substringBefore('-').substringBefore('_')
    val long = runCatching { Locale.forLanguageTag(base).isO3Language }.getOrNull()?.ifEmpty { null } ?: base
    return BIBLIOGRAPHIC[long] ?: long
}
