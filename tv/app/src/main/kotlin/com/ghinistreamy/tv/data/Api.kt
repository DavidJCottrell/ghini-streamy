@file:OptIn(ExperimentalSerializationApi::class)

package com.ghinistreamy.tv.data

import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response

/** A failure whose [message] can be shown to a person. */
class ApiException(val status: Int?, val code: String, override val message: String, cause: Throwable? = null) :
    IOException(message, cause) {
    val isSignedOut get() = status == 401
}

val apiJson = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    explicitNulls = false
}

/** Adds the sign-in to requests for our own server, and to nothing else. */
class TokenInterceptor(private val session: () -> Session) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val current = session()
        val server = current.serverUrl
        val token = current.active?.token
        val isOurs = server != null && request.url.host == server.host && request.url.port == server.port
        if (!isOurs || token == null || request.header("Authorization") != null) return chain.proceed(request)
        return chain.proceed(request.newBuilder().header("Authorization", "Bearer $token").build())
    }
}

fun createHttpClient(session: () -> Session): OkHttpClient = OkHttpClient.Builder()
    .connectTimeout(8, TimeUnit.SECONDS)
    .readTimeout(20, TimeUnit.SECONDS)
    .addInterceptor(TokenInterceptor(session))
    .build()

class Api(
    private val http: OkHttpClient,
    private val session: () -> Session,
    private val onSignedOut: (token: String) -> Unit,
) {
    /** Checks an address before it is saved. */
    suspend fun serverInfo(server: HttpUrl): ServerInfo = send("GET", "server", server = server)

    /** The server looks for a newer version first. */
    suspend fun tvApp(): TvAppInfo = send("GET", "tv-app", query = mapOf("check" to "true"))

    suspend fun startPairing(deviceName: String): PairingStart =
        send("POST", "auth/pairing", body = buildJsonObject { put("deviceName", deviceName) })

    suspend fun pollPairing(secret: String): PairingStatus =
        send("POST", "auth/pairing/poll", body = buildJsonObject { put("secret", secret) })

    suspend fun signOut(profile: Profile) {
        send<JsonElement>("POST", "auth/logout", token = profile.token)
    }

    /** Who is waiting for an account. Only admins may ask, so for anyone else there is nobody. */
    suspend fun signups(): List<Signup> = try {
        send("GET", "signups")
    } catch (error: ApiException) {
        // 404 is a server too old to take requests.
        if (error.status == 403 || error.status == 404) emptyList() else throw error
    }

    suspend fun approveSignup(id: String) {
        send<JsonElement>("POST", "signups", id, "approve")
    }

    suspend fun rejectSignup(id: String) {
        send<JsonElement>("DELETE", "signups", id)
    }

    suspend fun home(): Home = send("GET", "home")

    suspend fun movies(offset: Int, limit: Int = PAGE_SIZE): MoviePage =
        send("GET", "movies", query = mapOf("offset" to "$offset", "limit" to "$limit"))

    suspend fun shows(offset: Int, limit: Int = PAGE_SIZE): ShowPage =
        send("GET", "shows", query = mapOf("offset" to "$offset", "limit" to "$limit"))

    suspend fun movie(id: String): MovieDetail = send("GET", "movies", id)

    suspend fun show(id: String): ShowDetail = send("GET", "shows", id)

    suspend fun episode(id: String): EpisodeDetail = send("GET", "episodes", id)

    suspend fun search(text: String): SearchResults = send("GET", "search", query = mapOf("q" to text))

    /** The groups of whoever [token] belongs to, or of the person watching. A server too old for them has none. */
    suspend fun groups(token: String? = null): Groups = try {
        send("GET", "groups", token = token)
    } catch (error: ApiException) {
        if (error.status == 404) Groups(emptyList()) else throw error
    }

    /** Makes this TV watch as a group for the person [token] belongs to, or as themself again. */
    suspend fun setWatching(groupId: String?, token: String) {
        val body = JsonObject(mapOf("groupId" to (groupId?.let(::JsonPrimitive) ?: JsonNull)))
        send<JsonElement>("PUT", "auth", "watching", body = body, token = token)
    }

    suspend fun groupMatches(groupId: String): List<Movie> = send("GET", "groups", groupId, "matches")

    /** Newest first. */
    suspend fun swipeRounds(): List<SwipeRound> = send("GET", "swipe/rounds")

    suspend fun swipeMatches(roundId: String): List<Movie> = send("GET", "swipe/rounds", roundId, "matches")

    /** Null when there is no address, or the server is too old to say. */
    suspend fun awayUrl(): HttpUrl? = try {
        send<Away>("GET", "away").url?.toHttpUrlOrNull()
    } catch (error: ApiException) {
        if (error.status == 404) null else throw error
    }

    suspend fun setWatched(id: String, watched: Boolean) {
        send<JsonElement>("PUT", "items", id, "watched", body = encode(SetWatchedRequest(watched)))
    }

    /** This person's own list, the latest added first. Null when the server is too old to keep one. */
    suspend fun favorites(): List<Title>? = try {
        send<List<Title>>("GET", "favorites")
    } catch (error: ApiException) {
        if (error.status == 404) null else throw error
    }

    /** For a film or a whole show. */
    suspend fun setFavorite(id: String, favorite: Boolean) {
        send<JsonElement>("PUT", "titles", id, "favorite", body = encode(SetFavoriteRequest(favorite)))
    }

    /** For only what this person chose to be warned about. A server too old for warnings has none switched on. */
    suspend fun warnings(titleId: String): TitleWarnings = try {
        send("GET", "titles", titleId, "warnings", query = mapOf("moments" to "true"))
    } catch (error: ApiException) {
        if (error.status == 404) TitleWarnings(state = "off", warnings = emptyList()) else throw error
    }

    /** When the warnings happen in a film or episode. A server too old for this has nothing to mark. */
    suspend fun warningMarks(itemId: String): WarningMarks = try {
        send("GET", "items", itemId, "warning-marks")
    } catch (error: ApiException) {
        if (error.status == 404) WarningMarks("off", emptyList(), emptyList()) else throw error
    }

    suspend fun startPlayback(request: StartPlaybackRequest): Playback =
        send("POST", "playbacks", body = encode(request))

    suspend fun reportProgress(id: String, progress: PlaybackProgressRequest) {
        send<JsonElement>("POST", "playbacks", id, "progress", body = encode(progress))
    }

    suspend fun stopPlayback(id: String, progress: PlaybackProgressRequest) {
        send<JsonElement>("POST", "playbacks", id, "stop", body = encode(progress))
    }

    /** Paths in responses are relative to the server. */
    fun absolute(path: String): String =
        session().serverUrl?.resolve(path)?.toString() ?: path

    private inline fun <reified T> encode(value: T) = apiJson.encodeToJsonElement(
        kotlinx.serialization.serializer<T>(),
        value,
    )

    private suspend inline fun <reified T> send(
        method: String,
        vararg path: String,
        query: Map<String, String> = emptyMap(),
        body: JsonElement? = null,
        server: HttpUrl? = null,
        token: String? = null,
    ): T {
        val text = exchange(method, path.asList(), query, body, server, token)
        return try {
            withContext(Dispatchers.Default) { apiJson.decodeFromString<T>(text) }
        } catch (error: SerializationException) {
            throw ApiException(null, "unreadable", "The server sent an answer this app does not understand.", error)
        }
    }

    private suspend fun exchange(
        method: String,
        path: List<String>,
        query: Map<String, String>,
        body: JsonElement?,
        server: HttpUrl?,
        token: String?,
    ): String {
        val current = session()
        val base = server ?: current.serverUrl
            ?: throw ApiException(null, "no_server", "Choose a server first.")
        val url = base.newBuilder().addPathSegments("api/v1").apply {
            path.forEach { segment ->
                if ('/' in segment) addPathSegments(segment) else addPathSegment(segment)
            }
            query.forEach { (name, value) -> addQueryParameter(name, value) }
        }.build()
        // Taken now, so that a late 401 signs out whoever sent the request and not whoever came next.
        val sentToken = token ?: if (server == null) current.active?.token else null
        val payload = if (method == "GET") null else (body ?: JsonObject(emptyMap())).toString().toRequestBody(JSON_TYPE)
        val request = Request.Builder().url(url).method(method, payload).apply {
            if (sentToken != null) header("Authorization", "Bearer $sentToken")
        }.build()

        val (status, text) = try {
            http.newCall(request).await()
        } catch (error: IOException) {
            throw ApiException(null, "unreachable", "Can't reach the server. Is it switched on?", error)
        }
        if (status in 200..299) return text

        val detail = runCatching { apiJson.decodeFromString<ApiErrorBody>(text).error }.getOrNull()
        if (status == 401 && sentToken != null) onSignedOut(sentToken)
        throw ApiException(status, detail?.code ?: "http_$status", detail?.message ?: "The server had a problem ($status).")
    }

    companion object {
        const val PAGE_SIZE = 60
        private val JSON_TYPE = "application/json".toMediaType()
    }
}

private suspend fun Call.await(): Pair<Int, String> = suspendCancellableCoroutine { continuation ->
    continuation.invokeOnCancellation { cancel() }
    enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) = continuation.resumeWithException(e)

        override fun onResponse(call: Call, response: Response) {
            val result = runCatching { response.use { it.code to it.body.string() } }
            result.fold(continuation::resume, continuation::resumeWithException)
        }
    })
}
