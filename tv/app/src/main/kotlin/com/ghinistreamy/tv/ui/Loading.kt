package com.ghinistreamy.tv.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.ghinistreamy.tv.Services
import com.ghinistreamy.tv.data.ApiException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

sealed interface Load<out T> {
    data object Busy : Load<Nothing>
    data class Failed(val message: String) : Load<Nothing>
    data class Ready<T>(val value: T) : Load<T>
}

/** Fetches what a screen shows. Coming back to the screen fetches again without blanking it. */
class LoaderViewModel<T>(private val services: Services, private val fetch: suspend () -> T) : ViewModel() {
    var state by mutableStateOf<Load<T>>(Load.Busy)
        private set
    private var job: Job? = null

    fun refresh() {
        job?.cancel()
        if (state is Load.Failed) state = Load.Busy
        job = viewModelScope.launch {
            try {
                services.awaitSaved()
                state = Load.Ready(fetch())
            } catch (error: ApiException) {
                // Old details are more use than an error message.
                if (state !is Load.Ready) state = Load.Failed(error.message)
            }
        }
    }
}
