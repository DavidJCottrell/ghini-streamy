package com.ghinistreamy.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import com.ghinistreamy.tv.App
import com.ghinistreamy.tv.Services
import com.ghinistreamy.tv.data.Quality
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.Shapes
import com.ghinistreamy.tv.ui.theme.Sizes
import com.ghinistreamy.tv.ui.theme.Type

val services: Services
    @Composable get() = (LocalContext.current.applicationContext as App).services

/** The highlighted button is white. The others are see-through, so there is never a doubt about which it is. */
@Composable
fun PillButton(label: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Surface(
        onClick = onClick,
        modifier = modifier.ignoresPressesFromElsewhere(),
        shape = ClickableSurfaceDefaults.shape(Shapes.pill),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = Colors.secondaryButton,
            contentColor = Colors.text,
            focusedContainerColor = Colors.text,
            focusedContentColor = Colors.background,
            pressedContainerColor = Colors.secondaryText,
            pressedContentColor = Colors.background,
        ),
    ) {
        Box(Modifier.heightIn(min = Sizes.button).padding(horizontal = 18.dp, vertical = 6.dp), Alignment.Center) {
            Text(label, style = Type.strong)
        }
    }
}

/** A tab that is only words. A line under it shows where the highlight is. */
@Composable
fun TextTab(label: String, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    var focused by remember { mutableStateOf(false) }
    val color = if (selected || focused) Colors.text else Colors.unselected
    Surface(
        onClick = onClick,
        modifier = modifier.ignoresPressesFromElsewhere().onFocusChanged { focused = it.isFocused },
        shape = ClickableSurfaceDefaults.shape(Shapes.thumbnail),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = Color.Transparent,
            contentColor = color,
            focusedContainerColor = Color.Transparent,
            focusedContentColor = color,
            pressedContainerColor = Color.Transparent,
            pressedContentColor = color,
        ),
    ) {
        Column(Modifier.width(IntrinsicSize.Max)) {
            Text(label, style = if (selected) Type.strong else Type.body, modifier = Modifier.padding(vertical = 4.dp))
            Box(Modifier.fillMaxWidth().height(2.dp).background(if (focused) Colors.text else Color.Transparent))
        }
    }
}

@Composable
fun Message(
    text: String,
    modifier: Modifier = Modifier,
    more: String? = null,
    action: String? = null,
    onAction: () -> Unit = {},
) {
    Column(
        modifier = modifier.fillMaxSize().padding(horizontal = Sizes.edge),
        verticalArrangement = Arrangement.spacedBy(Sizes.largeGap, Alignment.CenterVertically),
    ) {
        Text(text, style = Type.heading, modifier = Modifier.width(Sizes.textWidth))
        if (more != null) Text(more, color = Colors.secondaryText, modifier = Modifier.width(Sizes.textWidth))
        if (action != null) {
            val focus = rememberFocusMemory(first = "action")
            PillButton(action, onAction, Modifier.remembersFocus(focus, "action"))
        }
    }
}

/** A question that fills the screen, with two answers. */
@Composable
fun Choice(heading: String, more: String?, first: Pair<String, () -> Unit>, second: Pair<String, () -> Unit>) {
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

/** Shows [content] once there is something to show. */
@Composable
fun <T> Loaded(state: Load<T>, onRetry: () -> Unit, content: @Composable (T) -> Unit) = when (state) {
    Load.Busy -> Message("Loading")
    is Load.Failed -> Message(state.message, action = "Try again", onAction = onRetry)
    is Load.Ready -> content(state.value)
}

@Composable
fun ProgressLine(fraction: Float, height: Dp, modifier: Modifier = Modifier, track: Color = Colors.line) {
    Box(modifier.fillMaxWidth().height(height).background(track)) {
        Box(Modifier.fillMaxWidth(fraction).fillMaxHeight().background(Colors.text))
    }
}

fun joinFacts(vararg facts: String?): String = facts.filterNot { it.isNullOrBlank() }.joinToString(" · ")

fun countOf(count: Int, noun: String) = if (count == 1) "1 $noun" else "$count ${noun}s"

fun describeMinutes(minutes: Int): String = when {
    minutes < 60 -> "${minutes}m"
    minutes % 60 == 0 -> "${minutes / 60}h"
    else -> "${minutes / 60}h ${minutes % 60}m"
}

fun describeQuality(quality: Quality): String = listOfNotNull(quality.resolution, quality.hdr).joinToString(" ")

fun describeTime(milliseconds: Long): String {
    val seconds = milliseconds / 1000
    return "%d:%02d:%02d".format(seconds / 3600, seconds / 60 % 60, seconds % 60)
}
