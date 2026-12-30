package com.ghinistreamy.tv.ui.screens

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.ghinistreamy.tv.data.Api
import com.ghinistreamy.tv.data.Movie
import com.ghinistreamy.tv.data.Title
import com.ghinistreamy.tv.data.WatchingGroup
import com.ghinistreamy.tv.ui.GroupedStageGrid
import com.ghinistreamy.tv.ui.Loaded
import com.ghinistreamy.tv.ui.LoaderViewModel
import com.ghinistreamy.tv.ui.Message
import com.ghinistreamy.tv.ui.services
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope

/** The matches of one group, or of the time before there were groups. */
data class Matches(val name: String, val films: List<Movie>)

/** The films that everyone swiped right on. The swiping itself happens in the web app. */
@Composable
fun TogetherTab(onOpen: (Title) -> Unit, onDetails: (Title) -> Unit) {
    val services = services
    val session by services.sessions.session.collectAsStateWithLifecycle()
    val watching = session.group
    val model = viewModel(key = "together") { LoaderViewModel(services) { services.api.matches(watching) } }
    LifecycleResumeEffect(model) {
        model.refresh()
        onPauseOrDispose { }
    }
    Loaded(model.state, model::refresh) { matches ->
        if (matches.isEmpty()) {
            Message(
                "Films everyone swipes right on appear here.",
                more = "To start, open GhiniStreamy on your phones and choose Swipe.",
            )
        } else {
            GroupedStageGrid(matches.map { it.name to it.films }, onOpen, onDetails)
        }
    }
}

/**
 * Watching as a group, its matches. Watching as yourself, those of each of your groups, then any from before
 * there were groups. Lists with nothing in them are left out.
 */
suspend fun Api.matches(watching: WatchingGroup?): List<Matches> = coroutineScope {
    if (watching != null) {
        return@coroutineScope listOf(Matches(watching.name, groupMatches(watching.id))).filter { it.films.isNotEmpty() }
    }
    val groups = groups().groups.map { group -> async { Matches(group.name, groupMatches(group.id)) } }
    val earlier = swipeRounds()
        .filter { it.group == null && it.matchCount > 0 }
        .take(ROUNDS_REMEMBERED)
        .map { async { swipeMatches(it.id) } }
    val old = Matches("Earlier", earlier.awaitAll().flatten().distinctBy { it.id })
    (groups.awaitAll() + old).filter { it.films.isNotEmpty() }
}

/** The same number as in the web app. */
private const val ROUNDS_REMEMBERED = 20
