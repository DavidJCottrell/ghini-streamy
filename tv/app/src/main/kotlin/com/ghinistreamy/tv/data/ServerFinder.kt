package com.ghinistreamy.tv.data

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import java.net.Inet4Address
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import okhttp3.HttpUrl

/** Looks for GhiniStreamy servers that announce themselves on the home network. */
class ServerFinder(context: Context) {
    private val manager = context.getSystemService(NsdManager::class.java)

    /** Emits each server as it is found, until the collector stops. */
    fun search(): Flow<HttpUrl> = callbackFlow {
        val found = Channel<NsdServiceInfo>(Channel.UNLIMITED)
        val listener = object : NsdManager.DiscoveryListener {
            override fun onServiceFound(service: NsdServiceInfo) {
                found.trySend(service)
            }

            override fun onServiceLost(service: NsdServiceInfo) = Unit
            override fun onDiscoveryStarted(serviceType: String) = Unit
            override fun onDiscoveryStopped(serviceType: String) = Unit
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                close()
            }

            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
        }
        manager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
        // One at a time, because older versions of Android refuse to look up two at once.
        launch { for (service in found) resolve(service)?.let { trySend(it) } }
        awaitClose { runCatching { manager.stopServiceDiscovery(listener) } }
    }

    @Suppress("DEPRECATION") // The replacements need Android 14.
    private suspend fun resolve(service: NsdServiceInfo): HttpUrl? = suspendCancellableCoroutine { continuation ->
        manager.resolveService(
            service,
            object : NsdManager.ResolveListener {
                override fun onServiceResolved(resolved: NsdServiceInfo) {
                    val address = resolved.host as? Inet4Address
                    continuation.resume(
                        address?.hostAddress?.let {
                            HttpUrl.Builder().scheme("http").host(it).port(resolved.port).build()
                        },
                    )
                }

                override fun onResolveFailed(service: NsdServiceInfo, errorCode: Int) = continuation.resume(null)
            },
        )
    }

    private companion object {
        const val SERVICE_TYPE = "_ghinistreamy._tcp"
    }
}
