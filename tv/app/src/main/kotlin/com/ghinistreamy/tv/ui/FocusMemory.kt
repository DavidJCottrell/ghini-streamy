package com.ghinistreamy.tv.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged

/**
 * Remembers which item was highlighted, so that going back to a screen returns to the same place.
 * A remote has no pointer: if nothing is highlighted, the person is lost.
 */
class FocusMemory(key: String?, private val takesFocus: Boolean = true) {
    var key by mutableStateOf(key)
        internal set
    internal var waiting by mutableStateOf(takesFocus)

    /** Highlights an item, for when whatever was highlighted elsewhere on the screen has gone. */
    fun moveTo(key: String) {
        this.key = key
        waiting = takesFocus
    }

    /** Call with everything that can be highlighted, in order. Goes to the first if the last one has gone. */
    fun startAmong(keys: List<String>) {
        if (key in keys) return
        key = keys.firstOrNull()
        waiting = takesFocus
    }
}

@Composable
fun rememberFocusMemory(first: String? = null, takesFocus: Boolean = true): FocusMemory {
    val saver = Saver<FocusMemory, String>(
        save = { it.key.orEmpty() },
        restore = { FocusMemory(it.ifEmpty { null }, takesFocus) },
    )
    return rememberSaveable(saver = saver) { FocusMemory(first, takesFocus) }
}

@Composable
fun Modifier.remembersFocus(memory: FocusMemory, key: String): Modifier {
    val requester = remember { FocusRequester() }
    val isWanted = memory.waiting && memory.key == key
    LaunchedEffect(isWanted) {
        if (isWanted && runCatching { requester.requestFocus() }.isSuccess) memory.waiting = false
    }
    return this
        .focusRequester(requester)
        .onFocusChanged { if (it.isFocused && !memory.waiting) memory.key = key }
}
