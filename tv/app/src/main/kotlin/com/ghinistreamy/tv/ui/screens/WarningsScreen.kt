package com.ghinistreamy.tv.ui.screens

import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Text
import com.ghinistreamy.tv.data.Warning
import com.ghinistreamy.tv.ui.Message
import com.ghinistreamy.tv.ui.POWERED_BY
import com.ghinistreamy.tv.ui.WarningDetail
import com.ghinistreamy.tv.ui.WarningMark
import com.ghinistreamy.tv.ui.details
import com.ghinistreamy.tv.ui.isOff
import com.ghinistreamy.tv.ui.mark
import com.ghinistreamy.tv.ui.rememberFocusMemory
import com.ghinistreamy.tv.ui.rememberWarnings
import com.ghinistreamy.tv.ui.remembersFocus
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.DIMMED
import com.ghinistreamy.tv.ui.theme.Sizes
import com.ghinistreamy.tv.ui.theme.Type
import com.ghinistreamy.tv.ui.votes
import com.ghinistreamy.tv.ui.wasChecked

/** Every warning this person chose, with when it happens and what people wrote. Up and down go through them. */
@Composable
fun WarningsScreen(titleId: String) {
    val warnings = rememberWarnings(titleId) ?: return Message("Checking your content warnings")
    if (warnings.isOff) return Message("You have not chosen any content warnings.")
    if (!warnings.wasChecked) {
        return Message("Your content warnings could not be checked.", more = warnings.message)
    }
    val focus = rememberFocusMemory(first = "warning-0")
    Column(
        Modifier.fillMaxSize().padding(horizontal = Sizes.edge, vertical = Sizes.top),
        verticalArrangement = Arrangement.spacedBy(Sizes.gap),
    ) {
        Text("Content warnings", style = Type.filmSmall)
        Text(
            warnings.message ?: "These are votes and comments from the public, so they can be wrong. Versions of a film can differ in time.",
            color = Colors.secondaryText,
        )
        LazyColumn(Modifier.weight(1f).fillMaxWidth()) {
            warnings.warnings.forEachIndexed { index, warning ->
                item(key = "warning-$index") {
                    WarningRow(warning, Modifier.remembersFocus(focus, "warning-$index"))
                }
                val details = warning.details()
                // Each has a stop of its own, because together they can be taller than the screen.
                details.take(DETAILS_SHOWN).forEachIndexed { detailIndex, detail ->
                    val key = "warning-$index-$detailIndex"
                    item(key = key) {
                        DetailRow(
                            detail,
                            more = (details.size - DETAILS_SHOWN).takeIf { it > 0 && detailIndex == DETAILS_SHOWN - 1 },
                            Modifier.remembersFocus(focus, key),
                        )
                    }
                }
            }
        }
        Text(POWERED_BY, style = Type.small, color = Colors.secondaryText)
    }
}

@Composable
private fun WarningRow(warning: Warning, modifier: Modifier) {
    ReadableRow(modifier, warning.mark) {
        Text(warning.name, style = Type.strong)
        Text(warning.votes(), color = Colors.secondaryText)
        if (warning.mark != null && warning.yesVotes > 0 && warning.details().isEmpty()) {
            Text(
                if (warning.moments == null) {
                    "The times and comments could not be checked."
                } else {
                    "There are no times or comments to show."
                },
                color = Colors.secondaryText,
            )
        }
    }
}

@Composable
private fun DetailRow(detail: WarningDetail, more: Int?, modifier: Modifier) {
    ReadableRow(modifier, mark = null) {
        detail.heading?.let { Text(it, color = Colors.secondaryText) }
        detail.text?.let {
            Text("\u201C$it\u201D", maxLines = LINES_SHOWN, overflow = TextOverflow.Ellipsis)
        }
        if (more != null) Text("And $more more in the web app", color = Colors.secondaryText)
    }
}

/** Cannot be pressed, only read, and is bright while it is its turn. */
@Composable
private fun ReadableRow(modifier: Modifier, mark: String?, content: @Composable () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    Row(
        modifier
            .onFocusChanged { focused = it.isFocused }
            .focusable()
            .alpha(if (focused) 1f else DIMMED)
            .fillMaxWidth()
            .padding(vertical = Sizes.smallGap),
        horizontalArrangement = Arrangement.spacedBy(Sizes.gap),
    ) {
        WarningMark(mark)
        Column(Modifier.widthIn(max = 720.dp)) { content() }
    }
}

/** More than this is a lot of presses to get past. */
private const val DETAILS_SHOWN = 10

/** Something taller than the screen could not be read to its end. */
private const val LINES_SHOWN = 12
