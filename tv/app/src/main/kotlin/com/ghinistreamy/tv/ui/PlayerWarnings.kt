package com.ghinistreamy.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Text
import com.ghinistreamy.tv.data.WarningMark
import com.ghinistreamy.tv.data.WarningMarks
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.Shapes
import com.ghinistreamy.tv.ui.theme.Sizes
import com.ghinistreamy.tv.ui.theme.Type
import kotlinx.coroutines.delay

/** How long before a marker the notice appears. */
private const val NOTICE_BEFORE = 120
/** A single time has no end, so it counts as happening for this long. */
private const val LASTS = 30
private const val NOTICE_STAYS_MS = 12_000L

/** The warnings that are less than two minutes away, or happening. */
fun List<WarningMark>.dueAt(seconds: Long): List<WarningMark> =
    filter { seconds >= it.seconds - NOTICE_BEFORE && seconds <= (it.untilSeconds ?: (it.seconds + LASTS)) }

/** What to say now. It appears when the film comes close, including by skipping there, and goes by itself. */
@Composable
fun rememberWarningNotice(positionMs: Long, marks: List<WarningMark>): List<WarningMark> {
    val due = marks.dueAt(positionMs / 1000)
    var announced by remember { mutableStateOf(emptyList<WarningMark>()) }
    var notice by remember { mutableStateOf(emptyList<WarningMark>()) }
    LaunchedEffect(due) {
        val isNew = due.any { it !in announced }
        announced = due
        if (isNew) notice = due
    }
    LaunchedEffect(notice) {
        delay(NOTICE_STAYS_MS)
        notice = emptyList()
    }
    return due.filter { it in notice }
}

/** In a corner, and never highlighted, so the remote carries on working the film. */
@Composable
fun WarningNotice(marks: List<WarningMark>, positionMs: Long, modifier: Modifier = Modifier) {
    if (marks.isEmpty()) return
    Column(
        modifier
            .padding(top = Sizes.top, end = Sizes.edge)
            .width(320.dp)
            .background(Colors.panel, Shapes.thumbnail)
            .padding(Sizes.gap)
            .testTag("warning-notice"),
        verticalArrangement = Arrangement.spacedBy(Sizes.smallGap),
    ) {
        for (mark in marks) {
            Column {
                Text(mark.name, style = Type.strong)
                Text(if (positionMs / 1000 >= mark.seconds) "Around now" else "Around ${clock(mark.seconds)}")
            }
        }
        Text("Time from viewers' comments, so it may be off.", style = Type.small, color = Colors.unselected)
        Text(POWERED_BY, style = Type.small, color = Colors.unselected)
    }
}

/** Where on the progress line each warning is. Above the line, so it shows before and after. */
@Composable
fun TimelineMarks(marks: List<WarningMark>, durationMs: Long) {
    if (durationMs <= 0) return
    val duration = durationMs / 1000f
    BoxWithConstraints(Modifier.fillMaxWidth().height(6.dp)) {
        for (mark in marks.filter { it.seconds < duration }) {
            val length = minOf(duration, (mark.untilSeconds ?: mark.seconds).toFloat()) - mark.seconds
            Box(
                Modifier
                    .offset(x = maxWidth * (mark.seconds / duration) - 3.dp)
                    .width(maxOf(6.dp, maxWidth * (length / duration)))
                    .height(6.dp)
                    .background(Colors.text, Shapes.pill),
            )
        }
    }
}

/** Says beside the markers what they cannot: that no marker does not mean it is safe. */
@Composable
fun WarningKey(warnings: WarningMarks?) {
    if (warnings == null || warnings.state == "off") return
    if (warnings.state == "ready" && warnings.marks.isEmpty() && warnings.untimed.isEmpty()) return
    val text = listOfNotNull(
        "Not all your warnings could be checked.".takeIf { warnings.state != "ready" },
        "Warning times are approximate.".takeIf { warnings.marks.isNotEmpty() },
        "No time known for: ${warnings.untimed.joinToString()}.".takeIf { warnings.untimed.isNotEmpty() },
        POWERED_BY,
    ).joinToString(" ")
    Text(text, style = Type.small, color = Colors.secondaryText)
}
