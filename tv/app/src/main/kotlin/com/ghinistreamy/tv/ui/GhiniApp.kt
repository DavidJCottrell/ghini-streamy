package com.ghinistreamy.tv.ui

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import com.ghinistreamy.tv.data.ApiException
import com.ghinistreamy.tv.data.Episode
import com.ghinistreamy.tv.data.Movie
import com.ghinistreamy.tv.data.Show
import com.ghinistreamy.tv.data.Title
import com.ghinistreamy.tv.data.WatchingGroup
import com.ghinistreamy.tv.ui.screens.BrowseScreen
import com.ghinistreamy.tv.ui.screens.ConnectScreen
import com.ghinistreamy.tv.ui.screens.MovieScreen
import com.ghinistreamy.tv.ui.screens.OfferUpdateFirst
import com.ghinistreamy.tv.ui.screens.PairScreen
import com.ghinistreamy.tv.ui.screens.PlayerScreen
import com.ghinistreamy.tv.ui.screens.ShowAboutScreen
import com.ghinistreamy.tv.ui.screens.ShowScreen
import com.ghinistreamy.tv.ui.screens.WarningsScreen
import com.ghinistreamy.tv.ui.screens.WhoScreen
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

@Serializable
private data object BrowseRoute

@Serializable
private data class MovieRoute(val id: String)

@Serializable
private data class ShowRoute(val id: String)

@Serializable
private data class ShowAboutRoute(val id: String)

@Serializable
private data class WarningsRoute(val titleId: String)

/** [startSeconds] below zero means carry on where this person stopped. */
@Serializable
private data class PlayerRoute(val id: String, val startSeconds: Double = -1.0)

/** Decides between setting up, choosing a person and browsing. */
@Composable
fun GhiniApp() {
    val sessions = services.sessions
    val session by sessions.session.collectAsStateWithLifecycle()
    var addingPerson by rememberSaveable { mutableStateOf(false) }
    val active = session.active

    val updater = services.updater
    LifecycleResumeEffect(session.serverUrl) {
        updater.returned()
        if (session.serverUrl != null) updater.check()
        onPauseOrDispose { }
    }
    KeepGroupRight()

    when {
        session.serverUrl == null -> ConnectScreen()
        // Here too, so that an update can fix signing in.
        addingPerson || session.profiles.isEmpty() -> OfferUpdateFirst {
            PairScreen(canGoBack = session.profiles.isNotEmpty(), onDone = { addingPerson = false })
        }
        active == null -> WhoScreen(session.profiles, onAdd = { addingPerson = true })
        // A different person or group starts with a clean set of screens.
        else -> key(active.user.id, session.group?.id) { Screens() }
    }
}

/**
 * The server is what decides which group is being watched. Someone removed from a group on their phone, or a
 * group renamed there, is caught up with here each time the app comes back.
 */
@Composable
private fun KeepGroupRight() {
    val services = services
    val scope = rememberCoroutineScope()
    val userId = services.sessions.session.collectAsStateWithLifecycle().value.activeUserId
    LifecycleResumeEffect(userId) {
        val check = scope.launch {
            if (userId == null) return@launch
            val found = try {
                services.api.groups()
            } catch (_: ApiException) {
                return@launch
            }
            val group = found.groups.find { it.id == found.watching }
            services.sessions.update {
                if (it.activeUserId != userId) it else it.watching(userId, group?.let { g -> WatchingGroup(g.id, g.name) })
            }
        }
        onPauseOrDispose { check.cancel() }
    }
}

@Composable
private fun Screens() {
    val navigation = rememberNavController()
    val play = { id: String, start: Double? -> navigation.navigate(PlayerRoute(id, start ?: -1.0)) }
    // OK plays, and holding OK shows more about the film or show. A show has to be opened to choose an episode.
    val open = { title: Title ->
        when (title) {
            is Movie, is Episode -> play(title.id, null)
            is Show -> navigation.navigate(ShowRoute(title.id))
        }
    }
    val details = { title: Title ->
        when (title) {
            is Movie -> navigation.navigate(MovieRoute(title.id))
            is Show -> navigation.navigate(ShowAboutRoute(title.id))
            is Episode -> navigation.navigate(ShowRoute(title.showId))
        }
    }

    NavHost(
        navigation,
        startDestination = BrowseRoute,
        enterTransition = { EnterTransition.None },
        exitTransition = { ExitTransition.None },
    ) {
        composable<BrowseRoute> { OfferUpdateFirst { BrowseScreen(open, details) } }
        composable<MovieRoute> {
            val id = it.toRoute<MovieRoute>().id
            MovieScreen(id, play, onWarnings = { navigation.navigate(WarningsRoute(id)) })
        }
        composable<ShowRoute> {
            val id = it.toRoute<ShowRoute>().id
            ShowScreen(id, play, onAbout = { navigation.navigate(ShowAboutRoute(id)) })
        }
        composable<ShowAboutRoute> {
            val id = it.toRoute<ShowAboutRoute>().id
            ShowAboutScreen(
                id,
                play,
                onEpisodes = { navigation.navigate(ShowRoute(id)) },
                onWarnings = { navigation.navigate(WarningsRoute(id)) },
            )
        }
        composable<WarningsRoute> { WarningsScreen(it.toRoute<WarningsRoute>().titleId) }
        composable<PlayerRoute> {
            val route = it.toRoute<PlayerRoute>()
            PlayerScreen(
                itemId = route.id,
                startSeconds = route.startSeconds.takeIf { start -> start >= 0 },
                onExit = { navigation.popBackStack() },
            )
        }
    }
}
