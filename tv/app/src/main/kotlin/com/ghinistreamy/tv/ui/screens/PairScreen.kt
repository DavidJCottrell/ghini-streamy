package com.ghinistreamy.tv.ui.screens

import android.os.Build
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.Text
import com.ghinistreamy.tv.data.ApiException
import com.ghinistreamy.tv.data.PairingStatus
import com.ghinistreamy.tv.data.Profile
import com.ghinistreamy.tv.data.Session
import com.ghinistreamy.tv.ui.PillButton
import com.ghinistreamy.tv.ui.rememberFocusMemory
import com.ghinistreamy.tv.ui.remembersFocus
import com.ghinistreamy.tv.ui.services
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.Sizes
import com.ghinistreamy.tv.ui.theme.Type
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.delay

/** Shows a code to type into the web app, so nobody has to enter a password with a remote. */
@Composable
fun PairScreen(canGoBack: Boolean, onDone: () -> Unit) {
    val services = services
    val context = LocalContext.current
    val server = services.sessions.session.collectAsStateWithLifecycle().value.serverUrl.toString().trimEnd('/')
    var code by remember { mutableStateOf<String?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    val focus = rememberFocusMemory(first = "other")
    val retryFocus = key(problem) { rememberFocusMemory(first = "retry") }
    var attempt by remember { mutableIntStateOf(0) }

    BackHandler(enabled = canGoBack, onBack = onDone)

    LaunchedEffect(attempt) {
        val name = Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME) ?: Build.MODEL
        try {
            while (true) {
                val pairing = services.api.startPairing(name.ifBlank { "TV" }.take(60))
                code = pairing.code
                var status: PairingStatus
                do {
                    delay(pairing.pollIntervalSeconds.coerceAtLeast(1.0).seconds)
                    status = try {
                        services.api.pollPairing(pairing.secret)
                    } catch (error: ApiException) {
                        // Wi-Fi hiccups are not a reason to change the code someone is typing.
                        if (error.status != null) throw error
                        PairingStatus(PairingStatus.Status.WAITING)
                    }
                } while (status.status == PairingStatus.Status.WAITING)

                val token = status.token
                val user = status.user
                if (status.status == PairingStatus.Status.APPROVED && token != null && user != null) {
                    services.sessions.update { it.signedIn(Profile(user, token)) }
                    onDone()
                    return@LaunchedEffect
                }
                // Expired, so show a new code.
            }
        } catch (error: ApiException) {
            code = null
            problem = error.message
        }
    }

    Column(
        Modifier.fillMaxSize().padding(horizontal = Sizes.edge),
        verticalArrangement = Arrangement.spacedBy(Sizes.gap, Alignment.CenterVertically),
    ) {
        Text("Sign in on this TV", style = Type.filmSmall)
        val failure = problem
        if (failure == null) {
            Text(
                "Open GhiniStreamy on your phone or laptop, choose to add a TV, and type this code.",
                color = Colors.secondaryText,
            )
            Text(code ?: "······", style = Type.code, modifier = Modifier.testTag("pairing-code"))
            Text(
                "No account yet? Open $server in a browser and choose Create account.",
                color = Colors.secondaryText,
            )
        } else {
            Text(failure)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(Sizes.gap)) {
            if (failure != null) {
                PillButton(
                    "Try again",
                    onClick = {
                        problem = null
                        attempt++
                    },
                    modifier = Modifier.remembersFocus(retryFocus, "retry"),
                )
            }
            PillButton(
                if (canGoBack) "Cancel" else "Use a different server",
                onClick = { if (canGoBack) onDone() else services.sessions.update { Session() } },
                modifier = Modifier.remembersFocus(focus, "other"),
            )
        }
    }
}
