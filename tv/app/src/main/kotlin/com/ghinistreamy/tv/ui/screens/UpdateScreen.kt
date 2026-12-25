package com.ghinistreamy.tv.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.Text
import com.ghinistreamy.tv.ui.Choice
import com.ghinistreamy.tv.ui.ProgressLine
import com.ghinistreamy.tv.ui.services
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.Sizes
import com.ghinistreamy.tv.ui.theme.Type
import com.ghinistreamy.tv.update.Update

private const val WHAT_HAPPENS = "GhiniStreamy closes when it's done. Open it again to carry on."

/** Shows [content], unless there is a new version that nobody has put off. Never used around a playing film. */
@Composable
fun OfferUpdateFirst(content: @Composable () -> Unit) {
    val update by services.updater.update.collectAsStateWithLifecycle()
    val offered = update?.takeIf { it.wanted }
    if (offered == null) content() else UpdateScreen(offered.step)
}

@Composable
private fun UpdateScreen(step: Update.Step) {
    val updater = services.updater
    val later = "Later" to { updater.later() }
    when (step) {
        Update.Step.Ready, Update.Step.Asking -> {
            BackHandler { updater.later() }
            Choice("A new version is ready", WHAT_HAPPENS, "Update now" to updater::install, later)
        }
        Update.Step.NeedsAllowing -> {
            BackHandler { updater.later() }
            Choice(
                "Allow updates on this TV",
                "You only do this once. In the settings that open, switch on GhiniStreamy, then press Back.",
                "Open settings" to updater::openAllowing,
                later,
            )
        }
        is Update.Step.Failed -> {
            BackHandler { updater.later() }
            Choice("The update didn't work", step.message, "Try again" to updater::install, later)
        }
        is Update.Step.Downloading -> Updating(step.fraction)
        Update.Step.Installing -> Updating(1f)
    }
}

@Composable
private fun Updating(fraction: Float) {
    // Leaving now would only hide it.
    BackHandler { }
    Column(
        Modifier.fillMaxSize().padding(horizontal = Sizes.edge),
        verticalArrangement = Arrangement.spacedBy(Sizes.gap, Alignment.CenterVertically),
    ) {
        Text("Updating", style = Type.filmSmall)
        Text(WHAT_HAPPENS, color = Colors.secondaryText)
        ProgressLine(fraction, height = 4.dp, Modifier.padding(top = Sizes.gap).width(Sizes.textWidth))
    }
}
