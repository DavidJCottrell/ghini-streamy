package com.ghinistreamy.tv

import com.ghinistreamy.tv.data.*
import java.io.File
import kotlinx.serialization.KSerializer
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/** Holds the app's copy of the API's objects against the server's own description of them. */
class ContractTest {
    private val schemas = Json.parseToJsonElement(File(System.getProperty("openapi")!!).readText())
        .jsonObject["components"]!!.jsonObject["schemas"]!!.jsonObject

    @Test
    fun `everything read from the server is in the API`() {
        val problems = listOf(
            "ServerInfo" to ServerInfo.serializer(),
            "TvAppInfo" to TvAppInfo.serializer(),
            "User" to User.serializer(),
            "Signup" to Signup.serializer(),
            "Away" to Away.serializer(),
            "PairingStart" to PairingStart.serializer(),
            "PairingStatus" to PairingStatus.serializer(),
            "Artwork" to Artwork.serializer(),
            "WatchState" to WatchState.serializer(),
            "Quality" to Quality.serializer(),
            "Movie" to Movie.serializer(),
            "Show" to Show.serializer(),
            "Episode" to Episode.serializer(),
            "CastMember" to CastMember.serializer(),
            "Track" to Track.serializer(),
            "MediaFile" to MediaFile.serializer(),
            "MovieDetail" to MovieDetail.serializer(),
            "Season" to Season.serializer(),
            "ShowDetail" to ShowDetail.serializer(),
            "EpisodeDetail" to EpisodeDetail.serializer(),
            "MoviePage" to MoviePage.serializer(),
            "ShowPage" to ShowPage.serializer(),
            "SearchResults" to SearchResults.serializer(),
            "SwipeRound" to SwipeRound.serializer(),
            "Groups" to Groups.serializer(),
            "Group" to Group.serializer(),
            "Home" to Home.serializer(),
            "SubtitleTrack" to SubtitleTrack.serializer(),
            "Playback" to Playback.serializer(),
            "TitleWarnings" to TitleWarnings.serializer(),
            "Warning" to Warning.serializer(),
            "Moment" to Moment.serializer(),
            "WarningComment" to WarningComment.serializer(),
            "WarningMark" to WarningMark.serializer(),
            "WarningMarks" to WarningMarks.serializer(),
        ).flatMap { (name, serializer) -> problemsReading(name, serializer) }
        assertEquals(emptyList<String>(), problems)
    }

    @Test
    fun `everything sent to the server is in the API and nothing it needs is missing`() {
        val problems = listOf(
            "Capabilities" to Capabilities.serializer(),
            "StartPlaybackRequest" to StartPlaybackRequest.serializer(),
            "PlaybackProgressRequest" to PlaybackProgressRequest.serializer(),
            "SetWatchedRequest" to SetWatchedRequest.serializer(),
            "SetFavoriteRequest" to SetFavoriteRequest.serializer(),
        ).flatMap { (name, serializer) ->
            val ours = serializer.descriptor.fields().map { it.first }.toSet()
            val schema = schemas[name]!!.jsonObject
            (ours - schema.properties().keys).map { "$name.$it is not in the API" } +
                (schema.required() - ours).map { "$name.$it is required" }
        }
        assertEquals(emptyList<String>(), problems)
    }

    private fun problemsReading(name: String, serializer: KSerializer<*>): List<String> {
        val schema = schemas[name]?.jsonObject ?: return listOf("$name is not in the API")
        return serializer.descriptor.fields().mapNotNull { (field, nullable) ->
            val property = schema.properties()[field]
            when {
                property == null -> "$name.$field is not in the API"
                !nullable && field !in schema.required() -> "$name.$field can be missing"
                !nullable && property.canBeNull() -> "$name.$field can be null"
                else -> null
            }
        }
    }

    private fun SerialDescriptor.fields() =
        (0 until elementsCount).map { getElementName(it) to getElementDescriptor(it).isNullable }

    private fun JsonObject.properties() = this["properties"]!!.jsonObject
    private fun JsonObject.required() = this["required"]?.jsonArray.orEmpty().map { it.jsonPrimitive.content }.toSet()
    private fun Any.canBeNull() = (this as JsonObject)["anyOf"]?.jsonArray.orEmpty()
        .any { it.jsonObject["type"]?.jsonPrimitive?.content == "null" }
}
