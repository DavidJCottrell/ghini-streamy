@file:OptIn(ExperimentalSerializationApi::class)

package com.ghinistreamy.tv.data

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonClassDiscriminator

/*
 * The parts of the server's API that the TV uses. ContractTest compares these with docs/openapi.json,
 * so a mistake or a change in the API fails the build.
 */

@Serializable
data class ApiErrorBody(val error: Detail) {
    @Serializable
    data class Detail(val code: String, val message: String)
}

@Serializable
data class ServerInfo(
    val name: String,
    val version: String,
    val apiVersion: Int,
    val setupRequired: Boolean,
)

/** [build] is null while the server has no TV app to offer. */
@Serializable
data class TvAppInfo(val build: Int?)

/** What to open away from home. No address when the server is not on a Tailscale network. */
@Serializable
data class Away(val url: String?)

/** An account someone has asked for, which an admin has yet to approve. */
@Serializable
data class Signup(val id: String, val username: String, val displayName: String)

@Serializable
data class User(
    val id: String,
    val username: String,
    val displayName: String,
    val color: String,
)

@Serializable
data class PairingStart(
    val code: String,
    val secret: String,
    val expiresAt: String,
    val pollIntervalSeconds: Double,
)

@Serializable
data class PairingStatus(
    val status: Status,
    val token: String? = null,
    val user: User? = null,
) {
    @Serializable
    enum class Status {
        @SerialName("waiting") WAITING,
        @SerialName("approved") APPROVED,
        @SerialName("expired") EXPIRED,
    }
}

@Serializable
data class Artwork(val small: String, val medium: String, val large: String)

@Serializable
data class WatchState(
    val positionSeconds: Double,
    val durationSeconds: Double,
    val watched: Boolean,
) {
    /** How much has been seen, from 0 to 1. Zero once it counts as watched. */
    val fraction: Float
        get() = if (watched || durationSeconds <= 0) 0f else (positionSeconds / durationSeconds).toFloat().coerceIn(0f, 1f)
}

@Serializable
data class Quality(val resolution: String, val hdr: String? = null)

/** Anything that can appear on a card. */
@Serializable
@JsonClassDiscriminator("kind")
sealed interface Title {
    val id: String
    val title: String
}

/** Something that can be played by itself. */
sealed interface Playable : Title {
    val runtimeMinutes: Int?
    val quality: Quality?
    val watchState: WatchState?
}

@Serializable
@SerialName("movie")
data class Movie(
    override val id: String,
    override val title: String,
    val year: Int? = null,
    val poster: Artwork? = null,
    val backdrop: Artwork? = null,
    override val runtimeMinutes: Int? = null,
    override val quality: Quality? = null,
    override val watchState: WatchState? = null,
) : Playable

@Serializable
@SerialName("show")
data class Show(
    override val id: String,
    override val title: String,
    val year: Int? = null,
    val poster: Artwork? = null,
    val backdrop: Artwork? = null,
    val seasonCount: Int,
    val episodeCount: Int,
    val watchedCount: Int,
) : Title

@Serializable
@SerialName("episode")
data class Episode(
    override val id: String,
    override val title: String,
    val showId: String,
    val showTitle: String,
    val seasonNumber: Int,
    val episodeNumber: Int,
    val overview: String? = null,
    override val runtimeMinutes: Int? = null,
    val still: Artwork? = null,
    val showPoster: Artwork? = null,
    val showBackdrop: Artwork? = null,
    override val quality: Quality? = null,
    override val watchState: WatchState? = null,
) : Playable

@Serializable
data class CastMember(val name: String, val character: String? = null)

@Serializable
data class Track(
    val id: String,
    val label: String,
    val language: String? = null,
    val codec: String,
    val default: Boolean,
    val forced: Boolean,
    /** Its place among the file's tracks of the same type, or null when it is a separate file. */
    val position: Int? = null,
)

@Serializable
data class MediaFile(
    val id: String,
    val container: String,
    val videoCodec: String,
    val durationSeconds: Double,
    val quality: Quality,
    val audioTracks: List<Track>,
    val subtitleTracks: List<Track>,
)

@Serializable
data class MovieDetail(
    val id: String,
    val title: String,
    val year: Int? = null,
    val genres: List<String>,
    val certification: String? = null,
    val rating: Double? = null,
    val poster: Artwork? = null,
    val backdrop: Artwork? = null,
    val runtimeMinutes: Int? = null,
    val quality: Quality? = null,
    val watchState: WatchState? = null,
    val overview: String? = null,
    val tagline: String? = null,
    val cast: List<CastMember>,
    val directors: List<String>,
    /** Null when the server is too old to keep favorites. */
    val favorite: Boolean? = null,
    val files: List<MediaFile>,
)

@Serializable
data class Season(
    val seasonNumber: Int,
    val name: String,
    val episodes: List<Episode>,
)

@Serializable
data class ShowDetail(
    val id: String,
    val title: String,
    val year: Int? = null,
    val genres: List<String>,
    val certification: String? = null,
    val rating: Double? = null,
    val poster: Artwork? = null,
    val backdrop: Artwork? = null,
    val seasonCount: Int,
    val overview: String? = null,
    val cast: List<CastMember>,
    val directors: List<String>,
    /** Null when the server is too old to keep favorites. */
    val favorite: Boolean? = null,
    val seasons: List<Season>,
    val nextEpisode: Episode? = null,
)

@Serializable
data class EpisodeDetail(
    val id: String,
    val title: String,
    val showTitle: String,
    val seasonNumber: Int,
    val episodeNumber: Int,
    val nextEpisodeId: String? = null,
)

@Serializable
data class MoviePage(val items: List<Movie>, val total: Int)

@Serializable
data class ShowPage(val items: List<Show>, val total: Int)

@Serializable
data class SearchResults(
    val movies: List<Movie>,
    val shows: List<Show>,
    val episodes: List<Episode>,
)

/** A set of films that people swipe on together. */
@Serializable
data class SwipeRound(val id: String, val matchCount: Int, val group: SwipeRoundGroup? = null)

@Serializable
data class SwipeRoundGroup(val id: String, val name: String)

/** A group account, such as a couple or a family. People join it in the web app. */
@Serializable
data class Group(val id: String, val name: String, val members: List<User>)

/** [watching] is the group this TV's sign-in is watching as, if any. */
@Serializable
data class Groups(val groups: List<Group>, val watching: String? = null)

@Serializable
data class Home(
    val continueWatching: List<Title>,
    val nextUp: List<Episode>,
    val recentMovies: List<Movie>,
    val recentShows: List<Show>,
)

@Serializable
data class Capabilities(
    val containers: List<String>,
    val videoCodecs: List<String>,
    val audioCodecs: List<String>,
    val hdr: List<String>,
    val tenBitH264: Boolean = false,
    val maxHeight: Int? = null,
    val maxAudioChannels: Int = 2,
    val switchesTracks: Boolean = false,
    val imageSubtitles: Boolean = false,
)

@Serializable
data class StartPlaybackRequest(
    val itemId: String,
    val audioTrackId: String? = null,
    val subtitleTrackId: String? = null,
    val startSeconds: Double? = null,
    val capabilities: Capabilities,
)

@Serializable
data class SubtitleTrack(
    val id: String,
    val label: String,
    val language: String? = null,
    val codec: String,
    val default: Boolean,
    val forced: Boolean,
    val position: Int? = null,
    val url: String? = null,
)

@Serializable
data class Playback(
    val id: String,
    val itemId: String,
    val method: String,
    val reasons: List<String>,
    val url: String,
    val mimeType: String,
    val startSeconds: Double,
    val durationSeconds: Double,
    val audioTracks: List<Track>,
    val audioTrackId: String? = null,
    val subtitleTracks: List<SubtitleTrack>,
    val subtitleTrackId: String? = null,
    val subtitleDelivery: String,
)

@Serializable
data class PlaybackProgressRequest(val positionSeconds: Double, val paused: Boolean? = null)

@Serializable
data class SetWatchedRequest(val watched: Boolean)

@Serializable
data class SetFavoriteRequest(val favorite: Boolean)

/** `off`, `ready`, `unlisted` or `unavailable`. Anything else must be treated as not checked. */
@Serializable
data class TitleWarnings(val state: String, val message: String? = null, val warnings: List<Warning>)

/** [answer] is `yes`, `unclear`, `unknown` or `no`. Only `no` means that people voted no. */
@Serializable
data class Warning(
    val topicId: Int,
    val name: String,
    val answer: String,
    val yesVotes: Int,
    val noVotes: Int,
    /** When it happens. Null when that could not be looked up. */
    val moments: List<Moment>? = null,
    /** What else people wrote, the most helpful first. */
    val comments: List<WarningComment>? = null,
)

@Serializable
data class Moment(
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
    val seconds: Int? = null,
    val untilSeconds: Int? = null,
    val cue: String? = null,
    val comment: String? = null,
)

@Serializable
data class WarningComment(
    val text: String,
    val saysNo: Boolean = false,
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
)

/** Roughly when one of this person's warnings happens, in seconds from the start. */
@Serializable
data class WarningMark(val name: String, val seconds: Int, val untilSeconds: Int? = null)

/** [state] is `off`, `ready` or `unavailable`. [untimed] may be in it, but nobody has said when. */
@Serializable
data class WarningMarks(val state: String, val marks: List<WarningMark>, val untimed: List<String>)
