package com.ghinistreamy.tv

import android.app.Application
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import com.ghinistreamy.tv.data.Api
import com.ghinistreamy.tv.data.ServerFinder
import com.ghinistreamy.tv.data.SessionStore
import com.ghinistreamy.tv.data.createHttpClient
import com.ghinistreamy.tv.update.Updater
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.job
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.withTimeoutOrNull

class App : Application(), SingletonImageLoader.Factory {
    lateinit var services: Services
        private set

    override fun onCreate() {
        super.onCreate()
        services = Services(this)
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader = ImageLoader.Builder(context)
        .components { add(OkHttpNetworkFetcherFactory(callFactory = { services.http })) }
        .build()
}

/** Everything the screens share. Made once, when the app starts. */
class Services(app: Application) {
    val sessions = SessionStore(app)
    val http = createHttpClient { sessions.session.value }

    /** The first request for subtitles can take minutes, because the server reads the whole film for them. */
    val mediaHttp = http.newBuilder().readTimeout(3, TimeUnit.MINUTES).build()

    val api = Api(http, { sessions.session.value }) { token -> sessions.update { it.signedOut(token) } }
    val serverFinder = ServerFinder(app)

    /** For work that must finish after its screen has gone, such as saving where a film was stopped. */
    val background = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    val updater = Updater(app, api, mediaHttp, background)

    /** Waits for that work, so that a screen does not show progress from before the film was watched. */
    suspend fun awaitSaved() {
        withTimeoutOrNull(3_000) { background.coroutineContext.job.children.toList().joinAll() }
    }
}
