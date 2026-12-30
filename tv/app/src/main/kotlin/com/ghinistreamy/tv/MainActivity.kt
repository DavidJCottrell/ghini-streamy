package com.ghinistreamy.tv

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Surface
import androidx.tv.material3.SurfaceDefaults
import com.ghinistreamy.tv.ui.GhiniApp
import com.ghinistreamy.tv.ui.theme.GhiniTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val sessions = (application as App).services.sessions
        // With more than one person signed in, opening the app asks who is watching. A TV left on a group stays
        // there, since that is what it is nearly always used for.
        if (savedInstanceState == null && sessions.session.value.run { profiles.size > 1 && group == null }) {
            sessions.update { it.copy(activeUserId = null) }
        }
        setContent {
            GhiniTheme {
                Surface(
                    modifier = Modifier.fillMaxSize().semantics { testTagsAsResourceId = true },
                    shape = RectangleShape,
                    colors = SurfaceDefaults.colors(containerColor = MaterialTheme.colorScheme.background),
                ) { GhiniApp() }
            }
        }
    }
}
