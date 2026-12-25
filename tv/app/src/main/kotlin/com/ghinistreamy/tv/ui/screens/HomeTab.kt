package com.ghinistreamy.tv.ui.screens

import androidx.compose.runtime.Composable
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.viewmodel.compose.viewModel
import com.ghinistreamy.tv.data.Home
import com.ghinistreamy.tv.data.Title
import com.ghinistreamy.tv.ui.Loaded
import com.ghinistreamy.tv.ui.LoaderViewModel
import com.ghinistreamy.tv.ui.Message
import com.ghinistreamy.tv.ui.Stage
import com.ghinistreamy.tv.ui.StageRow
import com.ghinistreamy.tv.ui.services

@Composable
fun HomeTab(onOpen: (Title) -> Unit, onDetails: (Title) -> Unit) {
    val services = services
    val model = viewModel(key = "home") { LoaderViewModel(services) { services.api.home() } }
    LifecycleResumeEffect(model) {
        model.refresh()
        onPauseOrDispose { }
    }
    Loaded(model.state, model::refresh) { home ->
        val rows = home.rows()
        if (rows.all { it.titles.isEmpty() }) {
            Message("There is nothing in the library yet.")
        } else {
            Stage(rows, onOpen, onDetails)
        }
    }
}

private fun Home.rows() = listOf(
    StageRow("continue", "Keep watching", continueWatching),
    StageRow("next", "Next episodes", nextUp),
    StageRow("movies", "New films", recentMovies),
    StageRow("shows", "New shows", recentShows),
)
