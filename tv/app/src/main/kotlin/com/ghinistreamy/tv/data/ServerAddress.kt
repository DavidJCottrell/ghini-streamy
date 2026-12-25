package com.ghinistreamy.tv.data

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

const val DEFAULT_PORT = 8787

/** Turns what a person types, such as `192.168.1.20`, into the server's address. Null if it cannot be one. */
fun parseServerAddress(typed: String): HttpUrl? {
    val text = typed.trim().trimEnd('/')
    if (text.isEmpty()) return null
    val hasScheme = text.contains("://")
    val url = (if (hasScheme) text else "http://$text").toHttpUrlOrNull() ?: return null
    // OkHttp hides a missing port behind the scheme's default, so look for one in what was typed.
    val hasPort = Regex(""":\d+$""").containsMatchIn(text.substringAfter("://").substringBefore('/'))
    val port = if (hasPort || hasScheme) url.port else DEFAULT_PORT
    return HttpUrl.Builder().scheme(url.scheme).host(url.host).port(port).build()
}
