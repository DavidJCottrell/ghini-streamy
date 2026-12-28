package com.ghinistreamy.tv.ui.screens

import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.onFocusChanged
import androidx.tv.material3.Text
import com.ghinistreamy.tv.data.Warning
import com.ghinistreamy.tv.ui.Message
import com.ghinistreamy.tv.ui.POWERED_BY
import com.ghinistreamy.tv.ui.WarningMark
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
import com.ghinistreamy.tv.ui.words

/** Every warning this person chose, with when it happens. Up and down go through them. */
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
            warnings.message ?: "These are votes from the public, so they can be wrong. Versions of a film can differ in time.",
            color = Colors.secondaryText,
        )
        LazyColumn(Modifier.weight(1f).fillMaxWidth()) {
            itemsIndexed(warnings.warnings, key = { _, warning -> warning.topicId }) { index, warning ->
                WarningRow(warning, Modifier.remembersFocus(focus, "warning-$index"))
            }
        }
        Text(POWERED_BY, style = Type.small, color = Colors.secondaryText)
    }
}

@Composable
private fun WarningRow(warning: Warning, modifier: Modifier) {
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
        WarningMark(warning.mark)
        Column {
            Text(warning.name, style = Type.strong)
            Text(warning.votes(), color = Colors.secondaryText)
            for (moment in warning.moments.orEmpty().take(MOMENTS_SHOWN)) {
                val cue = moment.cue?.let { ". Just before: $it" }.orEmpty()
                Text(moment.words() + cue, color = Colors.secondaryText)
            }
            val more = warning.moments.orEmpty().size - MOMENTS_SHOWN
            if (more > 0) Text("And $more more on their site", color = Colors.secondaryText)
            if (warning.mark != null && warning.yesVotes > 0 && warning.moments.isNullOrEmpty()) {
                Text(
                    if (warning.moments == null) "The times could not be checked." else "Nobody has said when.",
                    color = Colors.secondaryText,
                )
            }
        }
    }
}

/** A row taller than the screen could not be read to its end. */
private const val MOMENTS_SHOWN = 6
