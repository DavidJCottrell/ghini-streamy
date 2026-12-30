package com.ghinistreamy.tv.data

import android.content.Context
import androidx.core.content.edit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** Someone who has signed in on this TV. */
@Serializable
data class Profile(val user: User, val token: String)

/** The group being watched as. The server keeps this for the sign-in; it is kept here to show its name. */
@Serializable
data class WatchingGroup(val id: String, val name: String)

@Serializable
data class Session(
    val server: String? = null,
    val profiles: List<Profile> = emptyList(),
    val activeUserId: String? = null,
    val group: WatchingGroup? = null,
) {
    val active: Profile? get() = profiles.find { it.user.id == activeUserId }
    val serverUrl: HttpUrl? get() = server?.toHttpUrlOrNull()

    /** A different server knows nothing of the old one's sign-ins. */
    fun connectedTo(url: HttpUrl) = if (url.toString() == server) this else Session(server = url.toString())

    fun signedIn(profile: Profile) = copy(
        profiles = profiles.filter { it.user.id != profile.user.id } + profile,
        activeUserId = profile.user.id,
        group = null,
    )

    /** Someone chose who is watching: themself, or one of their groups. */
    fun watching(userId: String, group: WatchingGroup?) = copy(activeUserId = userId, group = group)

    fun signedOut(token: String): Session {
        val gone = profiles.find { it.token == token } ?: return this
        return copy(
            profiles = profiles - gone,
            activeUserId = activeUserId.takeIf { it != gone.user.id },
            group = group.takeIf { activeUserId != gone.user.id },
        )
    }
}

/** Remembers the server and who is signed in, in storage only this app can read. */
class SessionStore(context: Context) {
    private val preferences = context.getSharedPreferences("session", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true }

    private val state = MutableStateFlow(load())
    val session: StateFlow<Session> = state.asStateFlow()

    @Synchronized
    fun update(change: (Session) -> Session) {
        val next = change(state.value)
        preferences.edit { putString(KEY, json.encodeToString(Session.serializer(), next)) }
        state.value = next
    }

    private fun load(): Session = preferences.getString(KEY, null)
        ?.let { runCatching { json.decodeFromString(Session.serializer(), it) }.getOrNull() }
        ?: Session()

    private companion object {
        const val KEY = "session"
    }
}
