package com.ghinistreamy.tv.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.nativeKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type

val KeyEvent.isOk: Boolean
    get() = key == Key.DirectionCenter || key == Key.Enter || key == Key.NumPadEnter

/** True for the first press, and not for the repeats that follow while a button is held. */
val KeyEvent.isFirstPress: Boolean
    get() = type == KeyEventType.KeyDown && nativeKeyEvent.repeatCount == 0

/**
 * Only reacts to OK when the press began here. Buttons act when OK is let go, so without this, holding OK to open
 * a film's page would also press the Play button that appears under the finger.
 */
@Composable
fun Modifier.ignoresPressesFromElsewhere(): Modifier {
    val press = remember { Press() }
    return this
        .onFocusChanged { if (!it.isFocused) press.beganHere = false }
        .onPreviewKeyEvent { event ->
            if (!event.isOk) return@onPreviewKeyEvent false
            if (event.isFirstPress) press.beganHere = true
            val ignore = !press.beganHere
            if (event.type == KeyEventType.KeyUp) press.beganHere = false
            ignore
        }
}

private class Press(var beganHere: Boolean = false)
