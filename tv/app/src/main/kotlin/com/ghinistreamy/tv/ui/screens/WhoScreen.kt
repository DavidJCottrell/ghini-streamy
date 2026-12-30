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
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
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
import com.ghinistreamy.tv.data.ApiException
import com.ghinistreamy.tv.data.Profile
import com.ghinistreamy.tv.data.WatchingGroup
import com.ghinistreamy.tv.ui.ignoresPressesFromElsewhere
import com.ghinistreamy.tv.ui.rememberFocusMemory
import com.ghinistreamy.tv.ui.remembersFocus
import com.ghinistreamy.tv.ui.services
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.DIMMED
import com.ghinistreamy.tv.ui.theme.Sizes
import com.ghinistreamy.tv.ui.theme.Type
import kotlinx.coroutines.launch

/** A group someone on this TV belongs to, with the sign-in that can watch as it. */
private data class Shared(val group: WatchingGroup, val member: Profile)

/** The screen is shared out between the people and groups that use it, half white and half dark. */
@Composable
fun WhoScreen(profiles: List<Profile>, onAdd: () -> Unit) {
    val services = services
    val sessions = services.sessions
    val scope = rememberCoroutineScope()
    var problem by remember { mutableStateOf<String?>(null) }
    val shared by produceState(emptyList<Shared>(), profiles) {
        value = profiles.flatMap { profile ->
            try {
                services.api.groups(profile.token).groups.map { Shared(WatchingGroup(it.id, it.name), profile) }
            } catch (_: ApiException) {
                emptyList()
            }
        }.distinctBy { it.group.id }
    }
    // The server is told first, so that the screens that follow fetch the right history.
    val choose = { profile: Profile, group: WatchingGroup? ->
        scope.launch {
            try {
                services.api.setWatching(group?.id, profile.token)
                sessions.update { it.watching(profile.user.id, group) }
            } catch (error: ApiException) {
                // A server too old for groups has nothing to be told.
                if (group == null && error.status == 404) {
                    sessions.update { it.watching(profile.user.id, null) }
                } else {
                    problem = error.message
                }
            }
        }
        Unit
    }
    val focus = rememberFocusMemory()
    focus.startAmong(profiles.map { it.user.id } + shared.map { it.group.id })
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.weight(1f)) {
            profiles.forEachIndexed { index, profile ->
                Part(
                    name = profile.user.displayName,
                    light = index % 2 == 0,
                    onClick = { choose(profile, null) },
                    modifier = Modifier.weight(2f).remembersFocus(focus, profile.user.id),
                )
            }
            shared.forEachIndexed { index, (group, member) ->
                Part(
                    name = group.name,
                    light = (profiles.size + index) % 2 == 0,
                    onClick = { choose(member, group) },
                    modifier = Modifier.weight(2f).remembersFocus(focus, group.id),
                )
            }
            val light = (profiles.size + shared.size) % 2 == 0
            Part("Add someone", light = light, onClick = onAdd, modifier = Modifier.weight(1f), small = true)
        }
        problem?.let { Text(it, Modifier.padding(Sizes.gap)) }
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
                // "Add someone" has the narrowest part, so it may take two lines once others share the screen.
                Text(
                    name,
                    style = if (small) Type.heading else Type.film,
                    maxLines = if (small) 2 else 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Box(Modifier.fillMaxWidth().height(3.dp).background(if (focused) ink else Color.Transparent))
            }
        }
    }
}
