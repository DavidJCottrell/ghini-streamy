package com.ghinistreamy.tv.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.Text
import com.ghinistreamy.tv.data.Episode
import com.ghinistreamy.tv.data.MovieDetail
import com.ghinistreamy.tv.data.ShowDetail
import com.ghinistreamy.tv.ui.Backdrop
import com.ghinistreamy.tv.ui.FilmTitle
import com.ghinistreamy.tv.ui.Loaded
import com.ghinistreamy.tv.ui.LoaderViewModel
import com.ghinistreamy.tv.ui.Message
import com.ghinistreamy.tv.ui.PillButton
import com.ghinistreamy.tv.ui.Stage
import com.ghinistreamy.tv.ui.StageRow
import com.ghinistreamy.tv.ui.countOf
import com.ghinistreamy.tv.ui.describeMinutes
import com.ghinistreamy.tv.ui.describeQuality
import com.ghinistreamy.tv.ui.joinFacts
import com.ghinistreamy.tv.ui.leftText
import com.ghinistreamy.tv.ui.rememberFocusMemory
import com.ghinistreamy.tv.ui.remembersFocus
import com.ghinistreamy.tv.ui.services
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.Sizes
import com.ghinistreamy.tv.ui.theme.Type
import kotlinx.coroutines.launch

@Composable
fun MovieScreen(id: String, onPlay: (id: String, startSeconds: Double?) -> Unit) {
    val services = services
    val api = services.api
    val scope = rememberCoroutineScope()
    val model = viewModel { LoaderViewModel(services) { api.movie(id) } }
    LifecycleResumeEffect(model) {
        model.refresh()
        onPauseOrDispose { }
    }
    Loaded(model.state, model::refresh) { movie ->
        val focus = rememberFocusMemory(first = "play")
        val left = movie.watchState?.leftText
        val watched = movie.watchState?.watched == true
        Box(Modifier.fillMaxSize()) {
            Backdrop(movie.backdrop, movie.poster)
            Column(
                Modifier.align(Alignment.BottomStart).padding(horizontal = Sizes.edge, vertical = Sizes.top),
                verticalArrangement = Arrangement.spacedBy(Sizes.gap),
            ) {
                FilmTitle(movie.title)
                Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                    Text(movie.facts())
                    if (left != null) Text(left, style = Type.strong)
                }
                Synopsis(movie.overview, lines = 4)
                movie.people()?.let { Text(it, style = Type.small, color = Colors.secondaryText) }
                Row(horizontalArrangement = Arrangement.spacedBy(Sizes.gap)) {
                    PillButton(
                        if (left != null) "Resume" else "Play",
                        { onPlay(id, null) },
                        Modifier.remembersFocus(focus, "play"),
                    )
                    if (left != null) PillButton("Start again", { onPlay(id, 0.0) })
                    PillButton(
                        if (watched) "Mark as not watched" else "Mark as watched",
                        onClick = {
                            scope.launch {
                                runCatching { api.setWatched(id, !watched) }
                                model.refresh()
                            }
                        },
                    )
                    FavoriteButton(id, movie.favorite, model::refresh)
                }
            }
        }
    }
}

/** The same stage as browsing, with a season in each row and its episodes side by side. */
@Composable
fun ShowScreen(id: String, onPlay: (id: String, startSeconds: Double?) -> Unit) {
    val services = services
    val api = services.api
    val model = viewModel { LoaderViewModel(services) { api.show(id) } }
    LifecycleResumeEffect(model) {
        model.refresh()
        onPauseOrDispose { }
    }
    Loaded(model.state, model::refresh) { show ->
        val rows = show.seasons.map { StageRow("season-${it.seasonNumber}", it.name, it.episodes) }
        if (rows.all { it.titles.isEmpty() }) return@Loaded Message("There are no episodes yet.")
        val next = show.nextEpisode
        Stage(
            rows = rows,
            onOpen = { onPlay(it.id, null) },
            onDetails = { onPlay(it.id, null) },
            startAt = next?.let { "season-${it.seasonNumber}/${it.id}" },
            backdrop = { show.backdrop },
            fallbackPoster = show.poster,
            words = { if (it is Episode) EpisodeWords(show, it, model::refresh) },
        )
    }
}

@Composable
private fun EpisodeWords(show: ShowDetail, episode: Episode, onChanged: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(Sizes.smallGap)) {
        FilmTitle(show.title)
        Text(show.facts(), color = Colors.secondaryText)
        // Beside the show's own details, because it is the show that becomes a favorite and not the episode.
        FavoriteButton(show.id, show.favorite, onChanged)
        Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            Text("${episode.episodeNumber}. ${episode.title}", style = Type.strong)
            val state = episode.watchState
            Text(
                joinFacts(
                    episode.runtimeMinutes?.let(::describeMinutes),
                    state?.leftText,
                    "Watched".takeIf { state?.watched == true },
                ),
            )
        }
        Synopsis(episode.overview, lines = 2)
    }
}

/** Nothing at all when [favorite] is null, which is what a server without favorites leads to. */
@Composable
private fun FavoriteButton(id: String, favorite: Boolean?, onChanged: () -> Unit) {
    if (favorite == null) return
    val api = services.api
    val scope = rememberCoroutineScope()
    PillButton(
        if (favorite) "Remove from favorites" else "Add to favorites",
        onClick = {
            scope.launch {
                runCatching { api.setFavorite(id, !favorite) }
                onChanged()
            }
        },
    )
}

@Composable
private fun Synopsis(text: String?, lines: Int) {
    if (text.isNullOrBlank()) return
    Text(text, maxLines = lines, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(Sizes.textWidth))
}

private fun MovieDetail.facts() = joinFacts(
    genres.firstOrNull(),
    year?.toString(),
    runtimeMinutes?.let(::describeMinutes),
    certification,
    quality?.let(::describeQuality),
)

private fun MovieDetail.people(): String? = listOfNotNull(
    directors.takeIf { it.isNotEmpty() }?.joinToString(prefix = "By "),
    cast.takeIf { it.isNotEmpty() }?.take(5)?.joinToString(prefix = "With ") { it.name },
).joinToString(". ").ifEmpty { null }

private fun ShowDetail.facts() = joinFacts(
    genres.firstOrNull(),
    year?.toString(),
    countOf(seasonCount, "season"),
    certification,
)
