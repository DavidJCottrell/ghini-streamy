package com.ghinistreamy.tv.ui.screens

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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import com.ghinistreamy.tv.data.Profile
import com.ghinistreamy.tv.ui.ignoresPressesFromElsewhere
import com.ghinistreamy.tv.ui.rememberFocusMemory
import com.ghinistreamy.tv.ui.remembersFocus
import com.ghinistreamy.tv.ui.services
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.DIMMED
import com.ghinistreamy.tv.ui.theme.Sizes
import com.ghinistreamy.tv.ui.theme.Type

/** The screen is shared out between the people who use it, half white and half dark. */
@Composable
fun WhoScreen(profiles: List<Profile>, onAdd: () -> Unit) {
    val sessions = services.sessions
    val focus = rememberFocusMemory()
    focus.startAmong(profiles.map { it.user.id })
    Row(Modifier.fillMaxSize()) {
        profiles.forEachIndexed { index, (user) ->
            Part(
                name = user.displayName,
                light = index % 2 == 0,
                onClick = { sessions.update { it.copy(activeUserId = user.id) } },
                modifier = Modifier.weight(2f).remembersFocus(focus, user.id),
            )
        }
        Part("Add someone", light = profiles.size % 2 == 0, onClick = onAdd, modifier = Modifier.weight(1f), small = true)
    }
}

@Composable
private fun Part(name: String, light: Boolean, onClick: () -> Unit, modifier: Modifier, small: Boolean = false) {
    var focused by remember { mutableStateOf(false) }
    val background = if (light) Colors.text else Colors.background
    val ink = if (light) Colors.background else Colors.text
    Surface(
        onClick = onClick,
        modifier = modifier.ignoresPressesFromElsewhere().fillMaxHeight().onFocusChanged { focused = it.isFocused },
        shape = ClickableSurfaceDefaults.shape(RectangleShape),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = background,
            contentColor = ink,
            focusedContainerColor = background,
            focusedContentColor = ink,
            pressedContainerColor = background,
            pressedContentColor = ink,
        ),
    ) {
        Box(Modifier.fillMaxSize().padding(Sizes.largeGap), contentAlignment = Alignment.Center) {
            Column(
                Modifier.width(IntrinsicSize.Max).alpha(if (focused) 1f else DIMMED),
                verticalArrangement = Arrangement.spacedBy(Sizes.smallGap),
            ) {
                Text(name, style = if (small) Type.heading else Type.film, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Box(Modifier.fillMaxWidth().height(3.dp).background(if (focused) ink else Color.Transparent))
            }
        }
    }
}
