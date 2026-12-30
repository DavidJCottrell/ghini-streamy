package com.ghinistreamy.tv.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageInstaller.SessionParams
import android.os.Build
import android.provider.Settings
import android.util.Log
import androidx.core.content.IntentCompat
import androidx.core.net.toUri
import com.ghinistreamy.tv.App
import com.ghinistreamy.tv.BuildConfig
import com.ghinistreamy.tv.data.Api
import com.ghinistreamy.tv.data.ApiException
import java.io.IOException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request

/** A newer version of this app. [wanted] is false once someone has chosen to do it later. */
data class Update(val build: Int, val step: Step = Step.Ready, val wanted: Boolean = true) {
    sealed interface Step {
        data object Ready : Step

        /** Once for each TV, someone has to allow this app to install updates. */
        data object NeedsAllowing : Step
        data class Downloading(val fraction: Float) : Step
        data object Installing : Step

        /** Android is asking the person itself. */
        data object Asking : Step
        data class Failed(val message: String) : Step
    }
}

/**
 * Keeps the app up to date from the home server, which fetches new versions from GitHub. Since Android 12 an app that
 * has been allowed to may replace itself without Android asking each time. Android refuses anything signed with a
 * different key.
 */
class Updater(
    private val context: Context,
    private val api: Api,
    private val http: OkHttpClient,
    private val scope: CoroutineScope,
) {
    private val state = MutableStateFlow<Update?>(null)
    val update: StateFlow<Update?> = state.asStateFlow()

    fun check() {
        // Not worth a message: the screen itself says so when the server cannot be reached.
        scope.launch { lookNow() }
    }

    /** Whether there is a newer version, or null when the server could not be asked. */
    suspend fun lookNow(): Boolean? {
        val newest = try {
            api.tvApp().build ?: 0
        } catch (_: ApiException) {
            return null
        }
        state.update { current ->
            when {
                current?.step is Update.Step.Downloading || current?.step == Update.Step.Installing -> current
                newest <= BuildConfig.VERSION_CODE -> null
                current?.build == newest && current.step != Update.Step.Asking -> current
                else -> Update(newest)
            }
        }
        return newest > BuildConfig.VERSION_CODE
    }

    /** Carries on by itself once someone has come back from allowing it. */
    fun returned() {
        if (state.value?.step == Update.Step.NeedsAllowing && isAllowed()) install()
    }

    fun openAllowing() {
        val ours = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, "package:${context.packageName}".toUri())
        // Some TVs only have the list of every app, and some only the start of the settings.
        val screens = listOf(ours, Intent(ours.action), Intent(Settings.ACTION_SETTINGS))
        screens.any { runCatching { context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess }
    }

    private fun isAllowed() = context.packageManager.canRequestPackageInstalls()

    fun later() = state.update { it?.copy(wanted = false) }

    fun offerAgain() = state.update { it?.copy(wanted = true) }

    fun install() {
        val build = state.value?.build ?: return
        if (!isAllowed()) return step(Update.Step.NeedsAllowing)
        step(Update.Step.Downloading(0f))
        scope.launch {
            try {
                withContext(Dispatchers.IO) { downloadAndInstall(build) }
            } catch (error: IOException) {
                Log.w(TAG, "Could not download the update", error)
                step(Update.Step.Failed("The new version could not be downloaded."))
            } catch (error: SecurityException) {
                Log.w(TAG, "Not allowed to install apps", error)
                step(Update.Step.Failed("This TV does not let the app update itself."))
            }
        }
    }

    /** The app goes straight into Android's installer, so it never takes up space twice. */
    private fun downloadAndInstall(build: Int) {
        val installer = context.packageManager.packageInstaller
        installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }

        val request = Request.Builder().url(api.absolute("/api/v1/tv-app/$build.apk")).build()
        http.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IOException("The server answered ${response.code}")
            val size = response.body.contentLength()
            val params = SessionParams(SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(context.packageName)
                if (size > 0) setSize(size)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    setRequireUserAction(SessionParams.USER_ACTION_NOT_REQUIRED)
                }
            }
            val id = installer.createSession(params)
            installer.openSession(id).use { session ->
                session.openWrite("app", 0, size).use { output ->
                    val input = response.body.byteStream()
                    val buffer = ByteArray(64 * 1024)
                    var done = 0L
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        output.write(buffer, 0, count)
                        done += count
                        if (size > 0) step(Update.Step.Downloading(done.toFloat() / size))
                    }
                    session.fsync(output)
                }
                step(Update.Step.Installing)
                session.commit(resultIntent(id).intentSender)
            }
        }
    }

    /** Android adds the result to this, so it has to be changeable. It can only reach [InstallResultReceiver]. */
    private fun resultIntent(id: Int) = PendingIntent.getBroadcast(
        context,
        id,
        Intent(context, InstallResultReceiver::class.java),
        PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0,
    )

    /** When it works there is no answer: Android has closed this version by then. */
    internal fun onResult(result: Intent) {
        when (val status = result.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_SUCCESS -> Unit
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val question = IntentCompat.getParcelableExtra(result, Intent.EXTRA_INTENT, Intent::class.java) ?: return
                step(Update.Step.Asking)
                context.startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            PackageInstaller.STATUS_FAILURE_ABORTED -> step(Update.Step.Ready)
            else -> {
                Log.w(TAG, "Android refused the update: $status ${result.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
                step(
                    Update.Step.Failed(
                        when (status) {
                            PackageInstaller.STATUS_FAILURE_STORAGE -> "The TV is out of space. Remove an app you don't use."
                            else -> "The TV would not install the new version (problem $status)."
                        },
                    ),
                )
            }
        }
    }

    private fun step(step: Update.Step) = state.update { it?.copy(step = step) }

    private companion object {
        const val TAG = "Updater"
    }
}

/** Hears from Android how an installation went. */
class InstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) =
        (context.applicationContext as App).services.updater.onResult(intent)
}
