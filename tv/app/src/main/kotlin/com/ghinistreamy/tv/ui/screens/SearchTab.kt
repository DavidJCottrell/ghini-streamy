package com.ghinistreamy.tv.ui.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import com.ghinistreamy.tv.data.ApiException
import com.ghinistreamy.tv.data.SearchResults
import com.ghinistreamy.tv.data.Title
import com.ghinistreamy.tv.ui.Message
import com.ghinistreamy.tv.ui.Stage
import com.ghinistreamy.tv.ui.StageRow
import com.ghinistreamy.tv.ui.StageWords
import com.ghinistreamy.tv.ui.TextEntry
import com.ghinistreamy.tv.ui.rememberFocusMemory
import com.ghinistreamy.tv.ui.remembersFocus
import com.ghinistreamy.tv.ui.services
import com.ghinistreamy.tv.ui.theme.Sizes
import kotlinx.coroutines.delay

@Composable
fun SearchTab(onOpen: (Title) -> Unit, onDetails: (Title) -> Unit) {
    val api = services.api
    val focusManager = LocalFocusManager.current
    val focus = rememberFocusMemory(first = "text")
    var text by rememberSaveable { mutableStateOf("") }
    /** Results appear while someone is typing, and must not take the highlight away from the keyboard. */
    var chosen by rememberSaveable { mutableStateOf(false) }
    var results by remember { mutableStateOf<SearchResults?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(text) {
        problem = null
        if (text.isBlank()) {
            results = null
            return@LaunchedEffect
        }
        delay(300)
        try {
            results = api.search(text.trim())
        } catch (error: ApiException) {
            problem = error.message
        }
    }

    Box(Modifier.fillMaxSize()) {
        // Before the results, so that coming back to the screen returns to the result that was chosen.
        TextEntry(
            value = text,
            onChange = {
                text = it.take(100)
                chosen = false
            },
            placeholder = "Film, show, episode or actor",
            onDone = { focusManager.moveFocus(FocusDirection.Down) },
            action = ImeAction.Search,
            modifier = Modifier
                .zIndex(1f)
                .padding(start = Sizes.edge, top = 74.dp)
                .width(Sizes.textWidth)
                .remembersFocus(focus, "text")
                .testTag("search"),
        )
        val shown = results
        when {
            problem != null -> Message(problem.orEmpty())
            shown == null -> Unit
            shown.movies.isEmpty() && shown.shows.isEmpty() && shown.episodes.isEmpty() -> Message("Nothing found.")
            else -> Stage(
                rows = listOf(
                    StageRow("movies", "Films", shown.movies),
                    StageRow("shows", "Shows", shown.shows),
                    StageRow("episodes", "Episodes", shown.episodes),
                ),
                onOpen = {
                    chosen = true
                    onOpen(it)
                },
                onDetails = {
                    chosen = true
                    onDetails(it)
                },
                takesFocus = chosen,
                words = { StageWords(it, small = true) },
            )
        }
    }
}
