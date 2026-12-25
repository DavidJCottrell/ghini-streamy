@file:OptIn(ExperimentalTextApi::class)

package com.ghinistreamy.tv.ui.theme

import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.tv.material3.LocalContentColor
import androidx.tv.material3.LocalTextStyle
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.darkColorScheme
import com.ghinistreamy.tv.R

/*
 * "Lights Down", the look David chose: one film fills the screen, and the interface stays out of the way.
 * The whole look is decided in this file, and screens use these names instead of values of their own.
 * The design is drawn at 1920x1080. A TV has half as many dp as that, so its sizes are halved here.
 */

object Colors {
    val background = Color(0xFF0C0C0E)
    val text = Color.White
    val secondaryText = Color(0xFFD6D6DA)
    val unselected = Color(0xFFA9A9B0)
    val secondaryButton = Color(0x26FFFFFF)
    val panel = Color(0xF20C0C0E)
    val line = Color(0x40FFFFFF)
    val thumbnailLine = Color(0x99000000)

    /** Behind the name of a film that has no picture. */
    val noArtwork = Color(0xFF1C1C20)

    val fade = Brush.verticalGradient(0f to Color(0x000C0C0E), 0.62f to Color(0xD90C0C0E), 1f to background)

    /** The same fade the other way up, so the tabs can be read over bright artwork. */
    val topFade = Brush.verticalGradient(0f to Color(0xB30C0C0E), 1f to Color(0x000C0C0E))
}

object Sizes {
    val edge = 55.dp
    val top = 27.dp
    val gap = 13.dp
    val largeGap = 26.dp
    val smallGap = 8.dp

    val thumbnailWidth = 160.dp
    val thumbnailHeight = 90.dp
    val ring = 3.dp
    val rowHeight = 165.dp
    val bareRowHeight = 111.dp

    val button = 36.dp
    val roundButton = 48.dp
    val textWidth = 560.dp
    val panelWidth = 400.dp
}

object Shapes {
    val pill = CircleShape
    val thumbnail = RoundedCornerShape(5.dp)
}

const val DIMMED = 0.62f

private fun albertSans(weight: Int) = Font(
    R.font.albert_sans,
    FontWeight(weight),
    variationSettings = FontVariation.Settings(FontVariation.weight(weight)),
)

private val AlbertSans = FontFamily(albertSans(300), albertSans(400), albertSans(500), albertSans(600))

/** Nothing is smaller than 14sp, which is as small as reads well from a sofa. */
object Type {
    private val base = TextStyle(fontFamily = AlbertSans, color = Color.Unspecified)

    val film = base.copy(fontSize = 64.sp, lineHeight = 63.sp, fontWeight = FontWeight.Light, letterSpacing = (-0.025).em)
    val filmSmall = film.copy(fontSize = 44.sp, lineHeight = 45.sp)
    val heading = film.copy(fontSize = 28.sp, lineHeight = 32.sp)
    val code = film.copy(fontSize = 96.sp, lineHeight = 100.sp, letterSpacing = 0.12.em)
    val row = base.copy(fontSize = 16.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium)
    val body = base.copy(fontSize = 16.sp, lineHeight = 22.sp)
    val strong = body.copy(fontWeight = FontWeight.SemiBold)
    val small = base.copy(fontSize = 14.sp, lineHeight = 18.sp)
}

@Composable
fun GhiniTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Colors.text,
            onPrimary = Colors.background,
            background = Colors.background,
            onBackground = Colors.text,
            surface = Colors.background,
            onSurface = Colors.text,
        ),
    ) {
        CompositionLocalProvider(
            LocalContentColor provides Colors.text,
            LocalTextStyle provides Type.body,
            content = content,
        )
    }
}
