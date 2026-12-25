@file:androidx.annotation.OptIn(UnstableApi::class)

package com.ghinistreamy.tv.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import androidx.tv.material3.Text
import com.ghinistreamy.tv.playback.Phase
import com.ghinistreamy.tv.playback.PlayerViewModel
import com.ghinistreamy.tv.ui.Message
import com.ghinistreamy.tv.ui.PillButton
import com.ghinistreamy.tv.ui.ProgressLine
import com.ghinistreamy.tv.ui.describeTime
import com.ghinistreamy.tv.ui.isFirstPress
import com.ghinistreamy.tv.ui.rememberFocusMemory
import com.ghinistreamy.tv.ui.remembersFocus
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.Sizes
import com.ghinistreamy.tv.ui.theme.Type
import kotlinx.coroutines.delay

private const val SKIP_MS = 10_000L
private const val CONTROLS_STAY_MS = 5_000L

/** What is on top of the film. */
private enum class Panel { None, Controls, Audio, Subtitles, Details }

/**
 * With nothing on top: OK pauses, left and right skip, up and down bring up the controls.
 * Back closes whatever is on top, then leaves the film.
 */
@Composable
fun PlayerScreen(itemId: String, startSeconds: Double?, onExit: () -> Unit) {
    val model: PlayerViewModel = viewModel()
    val state = model.state
    var panel by remember { mutableStateOf(Panel.Controls) }
    var lastKeyAt by remember { mutableLongStateOf(0L) }
    val filmFocus = remember { FocusRequester() }

    LaunchedEffect(itemId) { model.open(itemId, startSeconds) }
    LifecycleStartEffect(model) {
        model.returnToScreen()
        onStopOrDispose { model.leaveScreen() }
    }
    val leave = {
        model.leaveScreen()
        onExit()
    }
    BackHandler {
        when {
            panel == Panel.None || state.phase != Phase.Playing -> leave()
            panel == Panel.Controls -> panel = Panel.None
            else -> panel = Panel.Controls
        }
    }
    // The controls go away by themselves while the film runs. Menus wait for an answer.
    LaunchedEffect(panel, lastKeyAt, state.playing) {
        if (panel == Panel.Controls && state.playing) {
            delay(CONTROLS_STAY_MS)
            panel = Panel.None
        }
    }
    LaunchedEffect(panel, state.phase) {
        if (panel == Panel.None && state.phase == Phase.Playing) filmFocus.requestFocus()
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .onPreviewKeyEvent { event ->
                if (event.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                lastKeyAt = System.nanoTime()
                when (event.key) {
                    Key.MediaPlayPause -> if (event.isFirstPress) model.togglePlaying()
                    Key.MediaPlay -> model.setPlaying(true)
                    Key.MediaPause, Key.MediaStop -> model.setPlaying(false)
                    Key.MediaFastForward -> model.seekBy(SKIP_MS)
                    Key.MediaRewind -> model.seekBy(-SKIP_MS)
                    Key.MediaNext -> if (event.isFirstPress) model.playNext()
                    else -> return@onPreviewKeyEvent false
                }
                if (panel == Panel.None) panel = Panel.Controls
                true
            },
    ) {
        Film(model)
        Box(
            Modifier
                .fillMaxSize()
                .testTag("film")
                .focusRequester(filmFocus)
                .onKeyEvent { event ->
                    if (event.type != KeyEventType.KeyDown || panel != Panel.None) return@onKeyEvent false
                    when (event.key) {
                        Key.DirectionCenter, Key.Enter, Key.NumPadEnter -> if (event.isFirstPress) model.togglePlaying()
                        Key.DirectionLeft -> model.seekBy(-SKIP_MS)
                        Key.DirectionRight -> model.seekBy(SKIP_MS)
                        Key.DirectionUp, Key.DirectionDown -> Unit
                        else -> return@onKeyEvent false
                    }
                    panel = Panel.Controls
                    true
                }
                .focusable(enabled = panel == Panel.None),
        )

        when (state.phase) {
            Phase.Loading -> Message("Loading")
            Phase.Failed -> Failure(model, leave)
            Phase.Ended -> Ending(model, leave)
            Phase.Playing -> {
                if (state.buffering) Message("Loading")
                when (panel) {
                    Panel.None -> Unit
                    Panel.Controls -> Controls(model) { panel = it }
                    Panel.Audio -> Menu(
                        heading = "Sound",
                        options = state.audioTracks.map { it.label },
                        chosen = state.audioTracks.indexOfFirst { it.id == state.audioTrackId },
                        onChoose = {
                            model.chooseAudio(state.audioTracks[it])
                            panel = Panel.None
                        },
                    )
                    Panel.Subtitles -> Menu(
                        heading = "Subtitles",
                        options = listOf("Off") + state.subtitleTracks.map { it.label },
                        chosen = state.subtitleTracks.indexOfFirst { it.id == state.subtitleTrackId } + 1,
                        onChoose = {
                            model.chooseSubtitles(state.subtitleTracks.getOrNull(it - 1))
                            panel = Panel.None
                        },
                    )
                    Panel.Details -> DetailsPanel(model) { panel = Panel.None }
                }
            }
        }
    }
}

/** The picture and the subtitles. Google's own view handles HDR, picture shape and subtitle placing. */
@Composable
private fun Film(model: PlayerViewModel) {
    val playing = model.state.playing
    AndroidView(
        factory = { context ->
            PlayerView(context).apply {
                useController = false
                isFocusable = false
                descendantFocusability = PlayerView.FOCUS_BLOCK_DESCENDANTS
                setShowBuffering(PlayerView.SHOW_BUFFERING_NEVER)
                player = model.player
            }
        },
        // Keeps the screensaver away while the film runs.
        update = { it.keepScreenOn = playing },
        onRelease = { it.player = null },
        modifier = Modifier.fillMaxSize(),
    )
}

@Composable
private fun Controls(model: PlayerViewModel, onPanel: (Panel) -> Unit) {
    val state = model.state
    val focus = rememberFocusMemory(first = "bar")
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
        Column(
            Modifier
                .fillMaxWidth()
                .background(Colors.fade)
                .padding(start = Sizes.edge, end = Sizes.edge, top = 60.dp, bottom = Sizes.top),
            verticalArrangement = Arrangement.spacedBy(Sizes.gap),
        ) {
            Column {
                Text(state.heading, style = Type.heading)
                state.subheading?.let { Text(it, color = Colors.secondaryText) }
            }
            SeekBar(model, Modifier.remembersFocus(focus, "bar"))
            Row(horizontalArrangement = Arrangement.spacedBy(Sizes.gap)) {
                PillButton(if (state.playing) "Pause" else "Play", model::togglePlaying)
                if (state.audioTracks.size > 1) PillButton("Sound", { onPanel(Panel.Audio) })
                if (state.subtitleTracks.isNotEmpty()) PillButton("Subtitles", { onPanel(Panel.Subtitles) })
                if (state.nextEpisodeId != null) PillButton("Next episode", model::playNext)
                PillButton("Playback details", { onPanel(Panel.Details) })
            }
        }
    }
}

/** While highlighted, left and right skip and OK pauses. */
@Composable
private fun SeekBar(model: PlayerViewModel, modifier: Modifier) {
    var focused by remember { mutableStateOf(false) }
    val duration = model.durationMs
    val fraction = if (duration > 0) (model.positionMs.toFloat() / duration).coerceIn(0f, 1f) else 0f
    Column(
        modifier
            .onFocusChanged { focused = it.isFocused }
            .onKeyEvent { event ->
                if (event.type != KeyEventType.KeyDown) return@onKeyEvent false
                when (event.key) {
                    Key.DirectionLeft -> model.seekBy(-SKIP_MS)
                    Key.DirectionRight -> model.seekBy(SKIP_MS)
                    Key.DirectionCenter, Key.Enter, Key.NumPadEnter -> if (event.isFirstPress) model.togglePlaying()
                    else -> return@onKeyEvent false
                }
                true
            }
            .focusable()
            .fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(Sizes.smallGap),
    ) {
        Box(Modifier.height(10.dp), contentAlignment = Alignment.Center) {
            ProgressLine(fraction, height = if (focused) 10.dp else 4.dp)
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(describeTime(model.positionMs), Modifier.testTag("position"), style = Type.small)
            Text("-${describeTime((duration - model.positionMs).coerceAtLeast(0))}", style = Type.small)
        }
    }
}

@Composable
private fun Menu(heading: String, options: List<String>, chosen: Int, onChoose: (Int) -> Unit) {
    val focus = rememberFocusMemory(first = "${chosen.coerceAtLeast(0)}")
    SidePanel(heading) {
        LazyColumn(verticalArrangement = Arrangement.spacedBy(Sizes.smallGap)) {
            itemsIndexed(options) { index, option ->
                PillButton(
                    if (index == chosen) "$option ✓" else option,
                    { onChoose(index) },
                    Modifier.remembersFocus(focus, "$index"),
                )
            }
        }
    }
}

/** For finding out why something does not play properly on a real TV. */
@Composable
private fun DetailsPanel(model: PlayerViewModel, onClose: () -> Unit) {
    val focus = rememberFocusMemory(first = "close")
    val details = model.details
    val device = remember { model.device }
    SidePanel("Playback details") {
        Column(verticalArrangement = Arrangement.spacedBy(Sizes.smallGap), modifier = Modifier.testTag("details")) {
            val how = when (details.method) {
                "direct" -> "The original file, untouched"
                "remux" -> "Repackaged by the server, same picture"
                "transcode" -> "Converted by the server"
                else -> details.method
            }
            Detail("How", (listOf(how) + details.reasons).joinToString("\n"))
            Detail("Picture", "${details.video}\n${details.videoDecoder}")
            Detail("Sound", "${details.audio}\n${details.audioDecoder.ifEmpty { "Sent to the speakers undecoded" }}")
            Detail("Frames missed", "${details.droppedFrames}")
            Detail("TV can show HDR kinds", device.displayHdrTypes.sorted().joinToString { hdrName(it) }.ifEmpty { "None" })
            Detail("TV passes on sound as", device.passthrough.joinToString { it.substringAfter('/') }.ifEmpty { "None" })
            if (details.problems.isNotEmpty()) Detail("Problems", details.problems.joinToString("\n"))
            PillButton("Close", onClose, Modifier.remembersFocus(focus, "close"))
        }
    }
}

private fun hdrName(type: Int) = when (type) {
    1 -> "Dolby Vision"
    2 -> "HDR10"
    3 -> "HLG"
    4 -> "HDR10+"
    else -> "type $type"
}

@Composable
private fun Detail(name: String, value: String) {
    Column {
        Text(name, style = Type.small, color = Colors.unselected)
        Text(value, style = Type.small)
    }
}

@Composable
private fun SidePanel(heading: String, content: @Composable () -> Unit) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.CenterEnd) {
        Column(
            Modifier
                .fillMaxHeight()
                .width(Sizes.panelWidth)
                .background(Colors.panel)
                .padding(start = Sizes.largeGap, end = Sizes.edge, top = Sizes.top, bottom = Sizes.top),
            verticalArrangement = Arrangement.spacedBy(Sizes.gap),
        ) {
            Text(heading, style = Type.heading)
            content()
        }
    }
}

@Composable
private fun Failure(model: PlayerViewModel, onExit: () -> Unit) = Choice(
    heading = model.state.error.orEmpty(),
    more = model.details.problems.lastOrNull(),
    first = "Try again" to model::retry,
    second = "Back" to onExit,
)

@Composable
private fun Ending(model: PlayerViewModel, onExit: () -> Unit) {
    if (model.state.nextEpisodeId == null) {
        LaunchedEffect(Unit) { onExit() }
    } else {
        Choice(model.state.heading, "That was ${model.state.subheading}", "Next episode" to model::playNext, "Back" to onExit)
    }
}

@Composable
private fun Choice(heading: String, more: String?, first: Pair<String, () -> Unit>, second: Pair<String, () -> Unit>) {
    val focus = rememberFocusMemory(first = "first")
    Column(
        Modifier.fillMaxSize().padding(horizontal = Sizes.edge),
        verticalArrangement = Arrangement.spacedBy(Sizes.gap, Alignment.CenterVertically),
    ) {
        Text(heading, style = Type.filmSmall, modifier = Modifier.width(Sizes.textWidth))
        if (more != null) Text(more, color = Colors.secondaryText, modifier = Modifier.width(Sizes.textWidth))
        Row(horizontalArrangement = Arrangement.spacedBy(Sizes.gap)) {
            PillButton(first.first, first.second, Modifier.remembersFocus(focus, "first"))
            PillButton(second.first, second.second)
        }
    }
}
