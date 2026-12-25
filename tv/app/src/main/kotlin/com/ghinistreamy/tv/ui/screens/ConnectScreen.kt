package com.ghinistreamy.tv.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardType
import androidx.tv.material3.Text
import com.ghinistreamy.tv.data.ApiException
import com.ghinistreamy.tv.data.parseServerAddress
import com.ghinistreamy.tv.ui.PillButton
import com.ghinistreamy.tv.ui.TextEntry
import com.ghinistreamy.tv.ui.rememberFocusMemory
import com.ghinistreamy.tv.ui.remembersFocus
import com.ghinistreamy.tv.ui.services
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.Sizes
import com.ghinistreamy.tv.ui.theme.Type
import kotlinx.coroutines.launch
import okhttp3.HttpUrl

@Composable
fun ConnectScreen() {
    val services = services
    val scope = rememberCoroutineScope()
    val focus = rememberFocusMemory(first = "address")
    var address by rememberSaveable { mutableStateOf("") }
    var problem by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val found = remember { mutableStateListOf<HttpUrl>() }

    LaunchedEffect(Unit) {
        services.serverFinder.search().collect { if (it !in found) found += it }
    }

    fun connect(server: HttpUrl?) {
        if (busy) return
        if (server == null) {
            problem = "That doesn't look like an address. It should be something like 192.168.1.20"
            return
        }
        busy = true
        problem = null
        scope.launch {
            try {
                val info = services.api.serverInfo(server)
                when {
                    info.name != "GhiniStreamy" -> problem = "Something answered, but it isn't GhiniStreamy."
                    info.setupRequired -> problem = "The server has no accounts yet. Open $server on a phone or laptop first."
                    else -> services.sessions.update { it.connectedTo(server) }
                }
            } catch (error: ApiException) {
                problem = error.message
            } finally {
                busy = false
            }
        }
    }

    Column(
        Modifier.fillMaxSize().padding(horizontal = Sizes.edge, vertical = Sizes.top),
        verticalArrangement = Arrangement.spacedBy(Sizes.gap, Alignment.CenterVertically),
    ) {
        Text("Find your server", style = Type.filmSmall)
        Text(
            if (found.isEmpty()) {
                "Looking on your home network. You can also type the server's address."
            } else {
                "Found on your home network:"
            },
            color = Colors.secondaryText,
        )
        found.forEach { server -> PillButton("Connect to ${server.host}", { connect(server) }) }
        TextEntry(
            value = address,
            onChange = { address = it },
            placeholder = "Such as 192.168.1.20",
            onDone = { connect(parseServerAddress(address)) },
            keyboard = KeyboardType.Uri,
            modifier = Modifier.width(Sizes.textWidth).remembersFocus(focus, "address").testTag("address"),
        )
        PillButton(if (busy) "Connecting" else "Connect", { connect(parseServerAddress(address)) })
        Text(problem.orEmpty(), modifier = Modifier.width(Sizes.textWidth))
    }
}
