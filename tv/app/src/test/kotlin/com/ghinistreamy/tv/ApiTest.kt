package com.ghinistreamy.tv

import com.ghinistreamy.tv.data.Api
import com.ghinistreamy.tv.data.ApiException
import com.ghinistreamy.tv.data.Episode
import com.ghinistreamy.tv.data.Movie
import com.ghinistreamy.tv.data.Profile
import com.ghinistreamy.tv.data.Session
import com.ghinistreamy.tv.data.User
import com.ghinistreamy.tv.data.WatchingGroup
import com.ghinistreamy.tv.data.createHttpClient
import com.ghinistreamy.tv.data.parseServerAddress
import com.ghinistreamy.tv.ui.screens.matches
import kotlinx.coroutines.runBlocking
import okhttp3.Request
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class ApiTest {
    private val server = MockWebServer()
    private val elsewhere = MockWebServer()
    private val person = Profile(User("u1", "sam", "Sam", "#e2725b"), "secret-token")
    private var session = Session()
    private val http = createHttpClient { session }
    private val api = Api(http, { session }) { token -> session = session.signedOut(token) }

    @Before
    fun start() {
        server.start()
        elsewhere.start()
        session = Session().connectedTo(server.url("/")).signedIn(person)
    }

    @After
    fun stop() {
        server.shutdown()
        elsewhere.shutdown()
    }

    @Test
    fun `home mixes films and episodes, and ignores fields added later`() = runBlocking {
        server.enqueue(
            MockResponse().setBody(
                """{"continueWatching":[
                    {"kind":"movie","id":"m1","title":"A Film","year":null,"poster":null,"brandNew":1},
                    {"kind":"episode","id":"e1","title":"Pilot","showId":"s1","showTitle":"A Show","seasonNumber":1,"episodeNumber":2}
                ],"nextUp":[],"recentMovies":[],"recentShows":[]}""",
            ),
        )
        val (film, episode) = api.home().continueWatching
        assertEquals("A Film", (film as Movie).title)
        assertEquals("A Show", (episode as Episode).showTitle)
        val request = server.takeRequest()
        assertEquals("/api/v1/home", request.path)
        assertEquals("Bearer secret-token", request.getHeader("Authorization"))
    }

    @Test
    fun `matches are listed by group, then any from before there were groups`() = runBlocking {
        val film = { id: String -> """{"kind":"movie","id":"$id","title":"Film $id"}""" }
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = when (request.path) {
                "/api/v1/groups" -> MockResponse().setBody(
                    """{"groups":[{"id":"g1","name":"Us","members":[]},{"id":"g2","name":"Family","members":[]}],
                        "watching":null}""",
                )
                "/api/v1/groups/g1/matches" -> MockResponse().setBody("[${film("a")}]")
                "/api/v1/groups/g2/matches" -> MockResponse().setBody("[]")
                "/api/v1/swipe/rounds" -> MockResponse().setBody(
                    """[{"id":"in-group","matchCount":1,"group":{"id":"g1","name":"Us"}},
                        {"id":"new","matchCount":2,"group":null},{"id":"none","matchCount":0},{"id":"old","matchCount":2}]""",
                )
                "/api/v1/swipe/rounds/new/matches" -> MockResponse().setBody("[${film("a")},${film("b")}]")
                "/api/v1/swipe/rounds/old/matches" -> MockResponse().setBody("[${film("b")},${film("c")}]")
                else -> MockResponse().setResponseCode(404)
            }
        }
        val listed = { watching: WatchingGroup? ->
            runBlocking { api.matches(watching) }.map { part -> part.name to part.films.map { it.id } }
        }
        assertEquals(listOf("Us" to listOf("a"), "Earlier" to listOf("a", "b", "c")), listed(null))
        assertEquals(listOf("Us" to listOf("a")), listed(WatchingGroup("g1", "Us")))
    }

    @Test
    fun `watching as a group, and going back, is said to the server`() = runBlocking {
        repeat(2) { server.enqueue(MockResponse().setBody("""{"ok":true}""")) }
        api.setWatching("g1", "secret-token")
        api.setWatching(null, "secret-token")
        val sent = server.takeRequest()
        assertEquals("/api/v1/auth/watching", sent.path)
        assertEquals("""{"groupId":"g1"}""", sent.body.readUtf8())
        assertEquals("""{"groupId":null}""", server.takeRequest().body.readUtf8())
    }

    @Test
    fun `favorites mix films and shows, and an older server has none`() = runBlocking {
        server.enqueue(
            MockResponse().setBody(
                """[{"kind":"show","id":"s1","title":"A Show","seasonCount":1,"episodeCount":2,"watchedCount":0},
                    {"kind":"movie","id":"m1","title":"A Film"}]""",
            ),
        )
        assertEquals(listOf("s1", "m1"), api.favorites()?.map { it.id })
        assertEquals("/api/v1/favorites", server.takeRequest().path)

        server.enqueue(MockResponse().setResponseCode(404).setBody("""{"error":{"code":"not_found","message":"Nothing."}}"""))
        assertNull(api.favorites())
    }

    @Test
    fun `warnings are off on an older server, but a failure is never mistaken for that`() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(404))
        assertEquals("off", api.warnings("m1").state)
        assertEquals("/api/v1/titles/m1/warnings?moments=true", server.takeRequest().path)

        server.enqueue(MockResponse().setResponseCode(500))
        assertEquals(500, runCatching { api.warnings("m1") }.exceptionOrNull().let { (it as ApiException).status })
    }

    @Test
    fun `the sign-in is never sent to another server`() {
        server.enqueue(MockResponse())
        elsewhere.enqueue(MockResponse())
        http.newCall(Request.Builder().url(server.url("/art/1.jpg")).build()).execute().close()
        http.newCall(Request.Builder().url(elsewhere.url("/art/1.jpg")).build()).execute().close()
        assertEquals("Bearer secret-token", server.takeRequest().getHeader("Authorization"))
        assertNull(elsewhere.takeRequest().getHeader("Authorization"))
    }

    @Test
    fun `a refused sign-in signs that person out`() {
        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":{"code":"signed_out","message":"Sign in again."}}"""))
        val error = assertThrows(ApiException::class.java) { runBlocking { api.home() } }
        assertTrue(error.isSignedOut)
        assertEquals("Sign in again.", error.message)
        assertEquals(emptyList<Profile>(), session.profiles)
    }

    @Test
    fun `a server that is off is explained in plain words`() {
        server.shutdown()
        val error = assertThrows(ApiException::class.java) { runBlocking { api.home() } }
        assertEquals("unreachable", error.code)
    }

    @Test
    fun `addresses can be typed the easy way`() {
        assertEquals("http://192.168.1.20:8787/", parseServerAddress(" 192.168.1.20 ").toString())
        assertEquals(80, parseServerAddress("192.168.1.20:80")?.port)
        assertEquals("http://lenovo.local:9000/", parseServerAddress("http://lenovo.local:9000/").toString())
        assertNull(parseServerAddress(""))
        assertNull(parseServerAddress("not an address"))
    }
}
