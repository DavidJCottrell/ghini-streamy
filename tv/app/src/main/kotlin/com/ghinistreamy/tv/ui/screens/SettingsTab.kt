package com.ghinistreamy.tv.ui.screens

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.Text
import com.ghinistreamy.tv.BuildConfig
import com.ghinistreamy.tv.R
import com.ghinistreamy.tv.data.ApiException
import com.ghinistreamy.tv.data.Signup
import com.ghinistreamy.tv.ui.POWERED_BY
import com.ghinistreamy.tv.ui.PillButton
import com.ghinistreamy.tv.ui.rememberFocusMemory
import com.ghinistreamy.tv.ui.remembersFocus
import com.ghinistreamy.tv.ui.services
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.Sizes
import com.ghinistreamy.tv.ui.theme.Type
import kotlinx.coroutines.launch

@Composable
fun SettingsTab() {
    val services = services
    val session by services.sessions.session.collectAsStateWithLifecycle()
    val profile = session.active ?: return
    val update by services.updater.update.collectAsStateWithLifecycle()
    // The server updates itself, so its version is worth seeing. Without an answer it is left out.
    val serverVersion by produceState<String?>(null, session.serverUrl) {
        value = session.serverUrl?.let { server ->
            try {
                services.api.serverInfo(server).version
            } catch (_: ApiException) {
                null
            }
        }
    }
    // For typing into a TV somewhere else. Left out when there is none.
    val awayHost by produceState<String?>(null, session.serverUrl) {
        value = try {
            services.api.awayUrl()?.host
        } catch (_: ApiException) {
            null
        }
    }
    val focus = rememberFocusMemory(first = "switch")

    Column(
        Modifier.fillMaxSize().padding(horizontal = Sizes.edge, vertical = Sizes.top),
        verticalArrangement = Arrangement.spacedBy(Sizes.gap, Alignment.Bottom),
    ) {
        Text(session.group?.name ?: profile.user.displayName, style = Type.film)
        session.group?.let {
            Text("Watching as ${it.name}, signed in as ${profile.user.displayName}", color = Colors.secondaryText)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(Sizes.gap)) {
            PillButton(
                "Switch who's watching",
                onClick = { services.sessions.update { it.copy(activeUserId = null, group = null) } },
                modifier = Modifier.remembersFocus(focus, "switch"),
            )
            PillButton(
                "Sign out",
                onClick = {
                    services.sessions.update { it.signedOut(profile.token) }
                    // The TV has already forgotten the sign-in, so it does not matter if this fails.
                    services.background.launch { runCatching { services.api.signOut(profile) } }
                },
            )
        }
        WaitingForAccount(onAnswered = { focus.moveTo("switch") })
        Column(Modifier.padding(top = Sizes.largeGap), verticalArrangement = Arrangement.spacedBy(Sizes.smallGap)) {
            Text("About", style = Type.row)
            val serverName = listOfNotNull("server", serverVersion).joinToString(" ")
            Text(
                "GhiniStreamy for TV ${BuildConfig.VERSION_NAME}, connected to $serverName at ${session.serverUrl?.host}",
                color = Colors.secondaryText,
            )
            awayHost?.let {
                Text("To use a TV away from home, turn on Tailscale there and type $it", color = Colors.secondaryText)
            }
            Text(
                "Choose your content warnings in the web app's settings. $POWERED_BY.",
                color = Colors.secondaryText,
            )
            if (update != null) {
                PillButton("Update to the new version", { services.updater.offerAgain() })
            } else {
                CheckForUpdates()
            }
            Row(horizontalArrangement = Arrangement.spacedBy(Sizes.gap), verticalAlignment = Alignment.CenterVertically) {
                Image(painterResource(R.drawable.tmdb_logo), contentDescription = "TMDB", Modifier.size(48.dp))
                Text(
                    "This product uses the TMDB API but is not endorsed or certified by TMDB.",
                    color = Colors.secondaryText,
                )
            }
        }
    }
}

/**
 * For admins: whoever has asked for an account, one at a time. The highlight moves away after an answer, so that
 * pressing OK twice cannot answer for the next person too.
 */
@Composable
private fun WaitingForAccount(onAnswered: () -> Unit) {
    val services = services
    val scope = rememberCoroutineScope()
    var answers by remember { mutableIntStateOf(0) }
    var waiting by remember { mutableStateOf(emptyList<Signup>()) }
    var problem by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(answers) {
        waiting = try {
            services.api.signups()
        } catch (_: ApiException) {
            // The rest of the screen matters more, so say nothing.
            emptyList()
        }
    }

    val first = waiting.firstOrNull() ?: return

    fun answer(send: suspend (String) -> Unit) {
        if (busy) return
        busy = true
        problem = null
        scope.launch {
            try {
                send(first.id)
                // Before the buttons go, so that something stays highlighted.
                onAnswered()
                waiting = waiting.drop(1)
                answers++
            } catch (error: ApiException) {
                problem = error.message
            } finally {
                busy = false
            }
        }
    }

    Column(Modifier.padding(top = Sizes.gap), verticalArrangement = Arrangement.spacedBy(Sizes.smallGap)) {
        val others = waiting.size - 1
        Text(
            "${first.displayName} (${first.username}) is waiting for an account" +
                if (others > 0) ", and $others more" else "",
        )
        problem?.let { Text(it, color = Colors.secondaryText) }
        Row(horizontalArrangement = Arrangement.spacedBy(Sizes.gap)) {
            PillButton("Approve ${first.displayName}", { answer(services.api::approveSignup) })
            PillButton("Reject", { answer(services.api::rejectSignup) })
        }
    }
}

/** A newer version takes over the screen by itself, so only the other answers are written here. */
@Composable
private fun CheckForUpdates() {
    val updater = services.updater
    val scope = rememberCoroutineScope()
    var checking by remember { mutableStateOf(false) }
    var answer by remember { mutableStateOf<String?>(null) }

    Row(horizontalArrangement = Arrangement.spacedBy(Sizes.gap), verticalAlignment = Alignment.CenterVertically) {
        // It stays pressable while it checks, so that the highlight does not move.
        PillButton("Check for updates", {
            if (checking) return@PillButton
            checking = true
            answer = "Checking…"
            scope.launch {
                answer = when (updater.lookNow()) {
                    false -> "No newer version yet."
                    null -> "Could not check. Try again in a moment."
                    true -> null
                }
                checking = false
            }
        })
        answer?.let { Text(it, color = Colors.secondaryText) }
    }
}
