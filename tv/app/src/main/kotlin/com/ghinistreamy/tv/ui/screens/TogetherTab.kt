package com.ghinistreamy.tv.ui.screens

import androidx.compose.runtime.Composable
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.viewmodel.compose.viewModel
import com.ghinistreamy.tv.data.Api
import com.ghinistreamy.tv.data.Movie
import com.ghinistreamy.tv.data.Title
import com.ghinistreamy.tv.ui.Loaded
import com.ghinistreamy.tv.ui.LoaderViewModel
import com.ghinistreamy.tv.ui.Message
import com.ghinistreamy.tv.ui.StageGrid
import com.ghinistreamy.tv.ui.services
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope

/** The films that everyone swiped right on. The swiping itself happens in the web app. */
@Composable
fun TogetherTab(onOpen: (Title) -> Unit, onDetails: (Title) -> Unit) {
    val services = services
    val model = viewModel(key = "together") { LoaderViewModel(services) { services.api.allMatches() } }
    LifecycleResumeEffect(model) {
        model.refresh()
        onPauseOrDispose { }
    }
    Loaded(model.state, model::refresh) { films ->
        if (films.isEmpty()) {
            Message(
                "Films you both swipe right on appear here.",
                more = "To start, open GhiniStreamy on your phones and choose Swipe.",
            )
        } else {
            StageGrid(films, onOpen, onDetails)
        }
    }
}

/** Every film matched on in recent rounds, newest round first, as the web app lists them. */
suspend fun Api.allMatches(): List<Movie> = coroutineScope {
    swipeRounds()
        .filter { it.matchCount > 0 }
        .take(ROUNDS_REMEMBERED)
        .map { async { swipeMatches(it.id) } }
        .awaitAll()
        .flatten()
        .distinctBy { it.id }
}

/** The same number as in the web app. */
private const val ROUNDS_REMEMBERED = 20
