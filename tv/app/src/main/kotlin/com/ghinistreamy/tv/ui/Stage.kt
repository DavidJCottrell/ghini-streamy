@file:OptIn(ExperimentalFoundationApi::class)

package com.ghinistreamy.tv.ui

import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import coil3.compose.AsyncImage
import com.ghinistreamy.tv.data.Artwork
import com.ghinistreamy.tv.data.Episode
import com.ghinistreamy.tv.data.Movie
import com.ghinistreamy.tv.data.Playable
import com.ghinistreamy.tv.data.Show
import com.ghinistreamy.tv.data.Title
import com.ghinistreamy.tv.data.WatchState
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.DIMMED
import com.ghinistreamy.tv.ui.theme.Shapes
import com.ghinistreamy.tv.ui.theme.Sizes
import com.ghinistreamy.tv.ui.theme.Type

/** A row of films at the bottom of the screen. [name] keeps the same film apart when it is in two rows. */
class StageRow(val name: String, val heading: String?, val titles: List<Title>) {
    fun keyOf(title: Title) = "$name/${title.id}"
}

/**
 * The heart of the design: the highlighted film fills the screen behind the rows it is chosen from.
 * Up and down change row, left and right change film.
 */
@Composable
fun Stage(
    rows: List<StageRow>,
    onOpen: (Title) -> Unit,
    onDetails: (Title) -> Unit,
    startAt: String? = null,
    takesFocus: Boolean = true,
    visibleRows: Int = 1,
    onNearEnd: () -> Unit = {},
    backdrop: (Title) -> Artwork? = { it.wideArt },
    fallbackPoster: Artwork? = null,
    words: @Composable (Title) -> Unit = { StageWords(it) },
) {
    val shown = rows.filter { it.titles.isNotEmpty() }
    val byKey = remember(rows) { shown.flatMap { row -> row.titles.map { row.keyOf(it) to it } }.toMap() }
    val focus = rememberFocusMemory(first = startAt, takesFocus = takesFocus)
    focus.startAmong(byKey.keys.toList())
    val current = byKey[focus.key] ?: byKey.values.firstOrNull() ?: return
    val currentRow = shown.indexOfFirst { focus.key?.startsWith(it.name + "/") == true }

    val rowHeight = if (shown.any { it.heading != null }) Sizes.rowHeight else Sizes.bareRowHeight
    val list = rememberLazyListState(initialFirstVisibleItemIndex = maxOf(0, currentRow))
    LaunchedEffect(currentRow) { if (currentRow >= 0) list.animateScrollToItem(currentRow) }
    LaunchedEffect(currentRow, shown.size) { if (currentRow >= shown.size - 3) onNearEnd() }

    Box(Modifier.fillMaxSize()) {
        Backdrop(backdrop(current), current.posterArt ?: fallbackPoster)
        Column(Modifier.align(Alignment.BottomStart).fillMaxWidth()) {
            Box(Modifier.padding(start = Sizes.edge, end = Sizes.edge, bottom = 21.dp)) { words(current) }
            val rowSpec = LocalBringIntoViewSpec.current
            CompositionLocalProvider(LocalBringIntoViewSpec provides RowsScrollThemselves) {
                LazyColumn(
                    state = list,
                    modifier = Modifier.fillMaxWidth().height(rowHeight * visibleRows),
                    // Lets the last row reach the top, where the highlight always is.
                    contentPadding = PaddingValues(bottom = rowHeight * (visibleRows - 1)),
                ) {
                    items(shown, key = { it.name }) { row ->
                        CompositionLocalProvider(LocalBringIntoViewSpec provides rowSpec) {
                            ThumbnailRow(row, focus, Modifier.height(rowHeight), onOpen, onDetails)
                        }
                    }
                }
            }
        }
    }
}

/** The stage with two rows showing, for a long list with no headings. */
@Composable
fun StageGrid(
    titles: List<Title>,
    onOpen: (Title) -> Unit,
    onDetails: (Title) -> Unit,
    onNearEnd: () -> Unit = {},
) = Stage(
    rows = titles.chunked(ACROSS).mapIndexed { index, row -> StageRow("$index", null, row) },
    onOpen = onOpen,
    onDetails = onDetails,
    visibleRows = 2,
    onNearEnd = onNearEnd,
    words = { StageWords(it, small = true) },
)

/** A grid in named parts, with each name above the first row of its part. */
@Composable
fun GroupedStageGrid(
    parts: List<Pair<String, List<Title>>>,
    onOpen: (Title) -> Unit,
    onDetails: (Title) -> Unit,
) = Stage(
    rows = parts.flatMapIndexed { part, (name, titles) ->
        titles.chunked(ACROSS).mapIndexed { index, row -> StageRow("$part.$index", name.takeIf { index == 0 }, row) }
    },
    onOpen = onOpen,
    onDetails = onDetails,
    visibleRows = 2,
    words = { StageWords(it, small = true) },
)

/** How many thumbnails fit side by side. */
private const val ACROSS = 5

/** The stage always scrolls by a whole row, so the usual "just enough to see it" is switched off. */
private val RowsScrollThemselves = object : BringIntoViewSpec {
    override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float) = 0f
}

@Composable
private fun ThumbnailRow(
    row: StageRow,
    focus: FocusMemory,
    modifier: Modifier,
    onOpen: (Title) -> Unit,
    onDetails: (Title) -> Unit,
) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(7.dp)) {
        if (row.heading != null) {
            Text(row.heading, style = Type.row, modifier = Modifier.padding(horizontal = Sizes.edge))
        }
        LazyRow(
            horizontalArrangement = Arrangement.spacedBy(Sizes.gap),
            contentPadding = PaddingValues(horizontal = Sizes.edge, vertical = 4.dp),
        ) {
            itemsIndexed(row.titles, key = { _, title -> title.id }) { _, title ->
                Thumbnail(
                    title,
                    onClick = { onOpen(title) },
                    onLongClick = { onDetails(title) },
                    modifier = Modifier.remembersFocus(focus, row.keyOf(title)),
                )
            }
        }
    }
}

@Composable
private fun Thumbnail(title: Title, onClick: () -> Unit, onLongClick: () -> Unit, modifier: Modifier) {
    var focused by remember { mutableStateOf(false) }
    val alpha by animateFloatAsState(if (focused) 1f else DIMMED, tween(180), label = "thumbnail")
    Surface(
        onClick = onClick,
        onLongClick = onLongClick,
        modifier = modifier
            .ignoresPressesFromElsewhere()
            .size(Sizes.thumbnailWidth, Sizes.thumbnailHeight)
            .onFocusChanged { focused = it.isFocused }
            .alpha(alpha)
            .semantics { contentDescription = title.spokenName },
        shape = ClickableSurfaceDefaults.shape(Shapes.thumbnail),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = Colors.noArtwork,
            contentColor = Colors.text,
            focusedContainerColor = Colors.noArtwork,
            focusedContentColor = Colors.text,
            pressedContainerColor = Colors.noArtwork,
            pressedContentColor = Colors.text,
        ),
        border = ClickableSurfaceDefaults.border(
            focusedBorder = Border(BorderStroke(Sizes.ring, Colors.text), shape = Shapes.thumbnail),
        ),
    ) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            val art = title.wideArt ?: title.posterArt
            Text(
                if (title is Episode) title.shortName else title.title,
                style = Type.small,
                textAlign = TextAlign.Center,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(Sizes.smallGap),
            )
            if (art != null) {
                AsyncImage(
                    services.api.absolute(art.medium),
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            }
            title.progress?.let {
                ProgressLine(
                    it,
                    height = 3.dp,
                    track = Colors.thumbnailLine,
                    modifier = Modifier.align(Alignment.BottomCenter).padding(horizontal = 8.dp, vertical = 7.dp),
                )
            }
        }
    }
}

/** The film's picture, with the fade that keeps the words readable. */
@Composable
fun Backdrop(wide: Artwork?, poster: Artwork?) {
    val api = services.api
    Box(Modifier.fillMaxSize().background(Colors.background)) {
        Crossfade(wide to poster, animationSpec = tween(350), label = "backdrop") { (wideArt, posterArt) ->
            Box(Modifier.fillMaxSize()) {
                if (wideArt != null) {
                    AsyncImage(
                        api.absolute(wideArt.large),
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize(),
                    )
                } else if (posterArt != null) {
                    // A poster stretched across a TV loses its top and bottom, so it stands to one side.
                    AsyncImage(
                        api.absolute(posterArt.large),
                        contentDescription = null,
                        contentScale = ContentScale.FillHeight,
                        modifier = Modifier.align(Alignment.CenterEnd).fillMaxHeight(),
                    )
                }
            }
        }
        Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(350.dp).background(Colors.fade))
    }
}

@Composable
fun StageWords(title: Title, small: Boolean = false) {
    Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
        FilmTitle(if (title is Episode) title.showTitle else title.title, small)
        Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            Text(title.facts, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            if (title is Playable) title.watchState?.leftText?.let { Text(it, style = Type.strong) }
        }
    }
}

@Composable
fun FilmTitle(text: String, small: Boolean = false) {
    // A long name at full size would push itself off the top.
    val style = if (small || text.length > 34) Type.filmSmall else Type.film
    Text(text, style = style, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 650.dp))
}

val Title.facts: String
    get() = when (this) {
        is Movie -> joinFacts(year?.toString(), runtimeMinutes?.let(::describeMinutes), quality?.let(::describeQuality))
        is Show -> joinFacts(year?.toString(), countOf(seasonCount, "season"), countOf(episodeCount, "episode"))
        is Episode -> joinFacts(shortName, title, runtimeMinutes?.let(::describeMinutes))
    }

val Episode.shortName: String get() = "S$seasonNumber E$episodeNumber"

val WatchState.leftText: String?
    get() = if (fraction <= 0f) null else "${((durationSeconds - positionSeconds) / 60).toInt().coerceAtLeast(1)} min left"

val Title.wideArt: Artwork?
    get() = when (this) {
        is Movie -> backdrop
        is Show -> backdrop
        is Episode -> still ?: showBackdrop
    }

val Title.posterArt: Artwork?
    get() = when (this) {
        is Movie -> poster
        is Show -> poster
        is Episode -> showPoster
    }

private val Title.progress: Float?
    get() = (this as? Playable)?.watchState?.fraction?.takeIf { it > 0f }

/** What a screen reader says, since the thumbnails have no words. */
private val Title.spokenName: String
    get() = if (this is Episode) "$showTitle, $shortName, $title" else title
