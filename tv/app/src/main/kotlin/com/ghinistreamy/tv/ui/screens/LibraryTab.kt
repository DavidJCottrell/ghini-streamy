package com.ghinistreamy.tv.ui.screens

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.ghinistreamy.tv.Services
import com.ghinistreamy.tv.data.Api
import com.ghinistreamy.tv.data.ApiException
import com.ghinistreamy.tv.data.Title
import com.ghinistreamy.tv.ui.Load
import com.ghinistreamy.tv.ui.Loaded
import com.ghinistreamy.tv.ui.Message
import com.ghinistreamy.tv.ui.Stage
import com.ghinistreamy.tv.ui.StageRow
import com.ghinistreamy.tv.ui.StageWords
import com.ghinistreamy.tv.ui.services
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

enum class LibraryKind { Films, Shows }

class LibraryViewModel(private val services: Services, private val kind: LibraryKind) : ViewModel() {
    var state by mutableStateOf<Load<List<Title>>>(Load.Busy)
        private set
    private var total = 0
    private var job: Job? = null

    /** Fetches again everything shown so far, so that progress is up to date. */
    fun refresh() {
        job?.cancel()
        if (state is Load.Failed) state = Load.Busy
        val wanted = maxOf(loaded().size, Api.PAGE_SIZE)
        fetchUntil(emptyList(), wanted)
    }

    fun loadMore() {
        val loaded = loaded()
        if (job?.isActive == true || loaded.size >= total) return
        fetchUntil(loaded, loaded.size + Api.PAGE_SIZE)
    }

    private fun loaded(): List<Title> = (state as? Load.Ready)?.value.orEmpty()

    private fun fetchUntil(start: List<Title>, wanted: Int) {
        job = viewModelScope.launch {
            try {
                services.awaitSaved()
                var titles = start
                do {
                    val page = page(titles.size)
                    titles = (titles + page).distinctBy { it.id }
                } while (page.isNotEmpty() && titles.size < minOf(wanted, total))
                state = Load.Ready(titles)
            } catch (error: ApiException) {
                if (state !is Load.Ready) state = Load.Failed(error.message)
            }
        }
    }

    private suspend fun page(offset: Int): List<Title> = when (kind) {
        LibraryKind.Films -> services.api.movies(offset).also { total = it.total }.items
        LibraryKind.Shows -> services.api.shows(offset).also { total = it.total }.items
    }
}

@Composable
fun LibraryTab(kind: LibraryKind, onOpen: (Title) -> Unit, onDetails: (Title) -> Unit) {
    val services = services
    val model = viewModel(key = kind.name) { LibraryViewModel(services, kind) }
    LifecycleResumeEffect(model) {
        model.refresh()
        onPauseOrDispose { }
    }
    Loaded(model.state, model::refresh) { titles ->
        if (titles.isEmpty()) {
            Message("Nothing here yet.")
        } else {
            Stage(
                rows = titles.chunked(ACROSS).mapIndexed { index, row -> StageRow("$index", null, row) },
                onOpen = onOpen,
                onDetails = onDetails,
                visibleRows = 2,
                onNearEnd = model::loadMore,
                words = { StageWords(it, small = true) },
            )
        }
    }
}

/** How many thumbnails fit side by side. */
private const val ACROSS = 5
