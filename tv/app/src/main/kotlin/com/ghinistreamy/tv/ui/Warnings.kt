package com.ghinistreamy.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.Text
import com.ghinistreamy.tv.Services
import com.ghinistreamy.tv.data.ApiException
import com.ghinistreamy.tv.data.Moment
import com.ghinistreamy.tv.data.TitleWarnings
import com.ghinistreamy.tv.data.Warning
import com.ghinistreamy.tv.data.WarningComment
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.Shapes
import com.ghinistreamy.tv.ui.theme.Sizes
import com.ghinistreamy.tv.ui.theme.Type
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Their terms ask for these exact words wherever the votes appear. */
const val POWERED_BY = "Powered by DoesTheDogDie.com"

private const val NOT_CHECKED = "Your content warnings could not be checked."
private const val LINES_SHOWN = 3
private const val TRY_AGAIN_MS = 15_000L

/** Apart from the title's own details, because these can take a while and must not hold up the page. */
class WarningsViewModel(private val services: Services, private val id: String) : ViewModel() {
    /** Null while they are being checked. */
    var warnings by mutableStateOf<TitleWarnings?>(null)
        private set
    private var job: Job? = null

    /** Keeps trying until there is an answer. */
    fun start() {
        job?.cancel()
        job = viewModelScope.launch {
            while (true) {
                val answer = try {
                    services.api.warnings(id)
                } catch (error: ApiException) {
                    TitleWarnings(state = "unavailable", message = error.message, warnings = emptyList())
                }
                if (!answer.wasChecked && warnings?.wasChecked == true) return@launch
                warnings = answer
                if (answer.wasChecked) return@launch
                delay(TRY_AGAIN_MS)
            }
        }
    }

    fun stop() {
        job?.cancel()
    }
}

@Composable
fun rememberWarnings(titleId: String): TitleWarnings? {
    val services = services
    val model = viewModel(key = "warnings-$titleId") { WarningsViewModel(services, titleId) }
    LifecycleResumeEffect(model) {
        model.start()
        onPauseOrDispose { model.stop() }
    }
    return model.warnings
}

/** The most worrying few, on the page of a film or show. Nothing at all for someone who chose none. */
@Composable
fun WarningLines(warnings: TitleWarnings?) {
    if (warnings == null) return CheckingWarnings()
    if (warnings.isOff) return
    if (!warnings.wasChecked) return WarningLine(mark = "?", text = NOT_CHECKED)
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        for (warning in warnings.warnings.take(LINES_SHOWN)) {
            val times = warning.moments.orEmpty().map { it.words() }.filter { it.isNotEmpty() }.joinToString("; ")
            val comments = warning.comments.orEmpty().size
            // The comments often say when, and the page of all warnings shows them.
            val more = times.ifEmpty { countOf(comments, "comment").takeIf { comments > 0 } }
            WarningLine(warning.mark, warning.name, joinFacts(warning.votes(), more))
        }
        val more = warnings.warnings.size - LINES_SHOWN
        Text(
            joinFacts(countOf(more, "more warning").takeIf { more > 0 }, POWERED_BY),
            style = Type.small,
            color = Colors.secondaryText,
        )
    }
}

/** Everything in a line or two, where there is little room. */
@Composable
fun WarningSummary(warnings: TitleWarnings?) {
    if (warnings == null) return CheckingWarnings()
    if (warnings.isOff) return
    if (!warnings.wasChecked) return WarningLine(mark = "?", text = NOT_CHECKED)
    WarningLine(
        mark = warnings.warnings.firstOrNull()?.mark,
        text = "${warnings.warnings.summary()} · $POWERED_BY",
        lines = 2,
    )
}

/** Most answers are instant, so this only appears for the slow ones. */
@Composable
private fun CheckingWarnings() {
    var slow by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        delay(500)
        slow = true
    }
    if (slow) Text("Checking your content warnings", color = Colors.secondaryText)
}

@Composable
private fun WarningLine(mark: String?, text: String, more: String? = null, lines: Int = 1) {
    Row(horizontalArrangement = Arrangement.spacedBy(Sizes.smallGap)) {
        WarningMark(mark)
        Text(text, style = if (mark == "!") Type.strong else Type.body, maxLines = lines, overflow = TextOverflow.Ellipsis)
        if (more != null) {
            Text(more, color = Colors.secondaryText, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** White for a yes and an outline for not knowing. A "no" has no mark, since a tick would promise too much. */
@Composable
fun WarningMark(mark: String?) {
    val shape = when (mark) {
        "!" -> Modifier.background(Colors.text, Shapes.pill)
        null -> Modifier
        else -> Modifier.border(1.dp, Colors.text, Shapes.pill)
    }
    Box(Modifier.size(22.dp).then(shape), contentAlignment = Alignment.Center) {
        if (mark != null) {
            Text(mark, style = Type.small, color = if (mark == "!") Colors.background else Colors.text)
        }
    }
}

val TitleWarnings.isOff get() = state == "off"

/** False also for a state this app has never heard of. */
val TitleWarnings.wasChecked get() = state == "off" || state == "ready" || state == "unlisted"

/** Anything that is not plainly a yes or a no counts as not known, including words from a newer server. */
val Warning.mark: String?
    get() = when (answer) {
        "yes" -> "!"
        "no" -> null
        else -> "?"
    }

fun Warning.votes(): String = when (answer) {
    "yes" -> "$yesVotes yes, $noVotes no"
    "no" -> "Voted no. $yesVotes yes, $noVotes no"
    "unclear" -> "Not clear. $yesVotes yes, $noVotes no"
    else -> "Not known. Nobody has voted."
}

/** Such as `S1 E3, around 21:00 to 22:30`. */
fun Moment.words(): String {
    val episode = when {
        episodeNumber == null -> null
        seasonNumber == null -> "Episode $episodeNumber"
        else -> "S$seasonNumber E$episodeNumber"
    }
    val time = seconds?.let { start ->
        val end = untilSeconds?.takeIf { it > start }
        "around ${clock(start)}" + if (end == null) "" else " to ${clock(end)}"
    }
    return listOfNotNull(episode, time).joinToString(", ").replaceFirstChar(Char::uppercase)
}

/** One thing that someone wrote or timed. Either part can be missing. */
data class WarningDetail(val heading: String?, val text: String?)

/** Everything people wrote or timed, with the times first. */
fun Warning.details(): List<WarningDetail> =
    moments.orEmpty().map { moment ->
        WarningDetail(moment.words() + moment.cue?.let { ". Just before: $it" }.orEmpty(), moment.comment)
    } + comments.orEmpty().map { WarningDetail(it.writer(), it.text) }

private fun WarningComment.writer(): String? {
    val where = when {
        episodeNumber != null -> Moment(seasonNumber, episodeNumber).words()
        seasonNumber != null -> "Season $seasonNumber"
        else -> null
    }
    return listOfNotNull(where, "From someone who voted no".takeIf { saysNo }).joinToString(". ").ifEmpty { null }
}

/** Every answer in as few words as possible. Long lists of the calmer ones are counted. */
fun List<Warning>.summary(): String = groupBy {
    when (it.answer) {
        "yes" -> ""
        "unclear" -> "Not clear: "
        "no" -> "Voted no: "
        else -> "Not known: "
    }
}.map { (heading, group) ->
    val counted = heading.isNotEmpty() && group.size > 2
    heading + if (counted) "${group.size} of your warnings" else group.joinToString { it.name }
}.joinToString(" · ")

internal fun clock(seconds: Int): String {
    val (hours, minutes, rest) = Triple(seconds / 3600, seconds / 60 % 60, seconds % 60)
    return if (hours > 0) "%d:%02d:%02d".format(hours, minutes, rest) else "%d:%02d".format(minutes, rest)
}
