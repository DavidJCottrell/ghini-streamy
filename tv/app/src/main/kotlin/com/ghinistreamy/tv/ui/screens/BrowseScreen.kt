package com.ghinistreamy.tv.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.zIndex
import com.ghinistreamy.tv.data.Title
import com.ghinistreamy.tv.ui.TextTab
import com.ghinistreamy.tv.ui.rememberFocusMemory
import com.ghinistreamy.tv.ui.remembersFocus
import com.ghinistreamy.tv.ui.theme.Colors
import com.ghinistreamy.tv.ui.theme.Sizes

private enum class Tab(val label: String) {
    Home("Home"),
    Films("Films"),
    Shows("Shows"),
    Favorites("Favorites"),
    Together("Together"),
    Search("Search"),
    Settings("Settings"),
}

/** The words along the top and whichever part of the library is chosen. */
@Composable
fun BrowseScreen(onOpen: (Title) -> Unit, onDetails: (Title) -> Unit) {
    var tab by rememberSaveable { mutableStateOf(Tab.Home) }
    val focus = rememberFocusMemory(first = tab.name)

    BackHandler(enabled = tab != Tab.Home) { tab = Tab.Home }

    Box(Modifier.fillMaxSize()) {
        // Before the content, so that the content asks for the highlight last and gets it.
        Row(
            Modifier.zIndex(1f).fillMaxWidth().background(Colors.topFade).padding(horizontal = Sizes.edge, vertical = Sizes.top),
            horizontalArrangement = Arrangement.spacedBy(Sizes.largeGap),
        ) {
            Tab.entries.forEach { entry ->
                TextTab(entry.label, entry == tab, { tab = entry }, Modifier.remembersFocus(focus, entry.name))
            }
        }
        when (tab) {
            Tab.Home -> HomeTab(onOpen, onDetails)
            Tab.Films -> LibraryTab(LibraryKind.Films, onOpen, onDetails)
            Tab.Shows -> LibraryTab(LibraryKind.Shows, onOpen, onDetails)
            Tab.Favorites -> FavoritesTab(onOpen, onDetails, onEmpty = { focus.moveTo(Tab.Favorites.name) })
            Tab.Together -> TogetherTab(onOpen, onDetails)
            Tab.Search -> SearchTab(onOpen, onDetails)
            Tab.Settings -> SettingsTab()
        }
    }
}
