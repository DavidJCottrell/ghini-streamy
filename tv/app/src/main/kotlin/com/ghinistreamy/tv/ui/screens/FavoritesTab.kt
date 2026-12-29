package com.ghinistreamy.tv.ui.screens

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.viewmodel.compose.viewModel
import com.ghinistreamy.tv.data.Title
import com.ghinistreamy.tv.ui.Loaded
import com.ghinistreamy.tv.ui.LoaderViewModel
import com.ghinistreamy.tv.ui.Message
import com.ghinistreamy.tv.ui.StageGrid
import com.ghinistreamy.tv.ui.services

/**
 * The films and shows this person marked. [onEmpty] is called when there is nothing here to highlight, such as after
 * taking the last one out.
 */
@Composable
fun FavoritesTab(onOpen: (Title) -> Unit, onDetails: (Title) -> Unit, onEmpty: () -> Unit) {
    val services = services
    val model = viewModel(key = "favorites") { LoaderViewModel(services) { services.api.favorites() } }
    LifecycleResumeEffect(model) {
        model.refresh()
        onPauseOrDispose { }
    }
    Loaded(model.state, model::refresh) { titles ->
        if (titles.isNullOrEmpty()) {
            LaunchedEffect(Unit) { onEmpty() }
            if (titles == null) {
                Message("Your server needs an update before it can keep favorites.")
            } else {
                Message(
                    "Films and shows you add to your favorites appear here.",
                    more = "To add one, hold OK on it and choose Add to favorites. Only you see this list.",
                )
            }
        } else {
            StageGrid(titles, onOpen, onDetails)
        }
    }
}
