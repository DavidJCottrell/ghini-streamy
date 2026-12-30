package com.ghinistreamy.tv.remotetest

import android.os.Build
import android.view.KeyEvent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Uses the app as a person would, with only the arrows, OK and Back, against the demo server running on the
 * computer that hosts the simulated TV. It keeps a picture of every screen.
 */
@RunWith(AndroidJUnit4::class)
class RemoteControlTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val device = UiDevice.getInstance(instrumentation)
    private val pictures = File(instrumentation.targetContext.getExternalFilesDir(null), "pictures").apply { mkdirs() }
    private var pictureCount = 0
    private val server = "http://10.0.2.2:8787/api/v1"
    private val alex by lazy { signIn("alex") }
    private val sam by lazy { signIn("sam") }

    @Test
    fun fromFirstLaunchToWatching() {
        connectAndSignIn()
        val problems = listOf<Pair<String, () -> Unit>>(
            "browsing" to ::browseHome,
            "watching" to ::watchAFilm,
            "watching a converted film" to { watchFormat("Maple", finds = "Maple Street Runners") },
            "watching a repackaged film" to { watchFormat("Below", finds = "Below the Ice") },
            "looking around" to ::lookAround,
            "keeping favorites" to ::keepFavorites,
            "being warned" to ::beWarned,
            "choosing a film matched on" to ::chooseTogether,
            "asking who is watching" to ::askWhoIsWatching,
            "letting someone in" to ::letSomeoneIn,
        ).mapNotNull { (name, step) -> problemWith(name, step) }
        assertEquals(emptyList<String>(), problems)
    }

    /** Each step starts from a freshly opened app, so one failure does not hide the next. */
    private fun problemWith(name: String, step: () -> Unit): String? {
        launch()
        see(By.text("Keep watching"))
        return try {
            step()
            null
        } catch (error: AssertionError) {
            picture("failed-${name.replace(' ', '-')}")
            "$name: ${error.message}\n${error.stackTraceToString()}"
        }
    }

    private fun connectAndSignIn() {
        launch()
        see(By.text("Find your server"))
        see(By.res("address").focused(true))
        picture("connect")
        type("10.0.2.2")
        press(KeyEvent.KEYCODE_ENTER)
        approve(code())
        see(By.text("Keep watching"))
    }

    private fun code(): String {
        val shown = see(By.res("pairing-code").text(Regex("[A-Z0-9]{6}").toPattern()))
        picture("pair")
        return shown.text
    }

    private fun approve(code: String) {
        call("POST", "/auth/pairing/approve", """{"code":"$code"}""", alex.token)
    }

    private fun browseHome() {
        settle()
        picture("home")
        press(KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_RIGHT)
        settle()
        picture("home-new-films")
        press(KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_RIGHT)
        settle()
        picture("home-scrolled")
    }

    private fun watchAFilm() {
        chooseTab("Search")
        search("Lantern", finds = "The Lantern Keeper")
        // Holding OK shows the film's page.
        holdOk()
        see(By.text("Play"))
        settle()
        picture("film")

        press(KeyEvent.KEYCODE_DPAD_CENTER)
        playsFor(3)
        val before = position()
        press(KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_RIGHT)
        assertTrue("Skipping did not move the film", position() >= before + 18)
        picture("player")

        focusOnPlayerButton("Subtitles")
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text("Off ✓"))
        picture("subtitles-menu")
        press(KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)
        Thread.sleep(3_000)
        picture("subtitles")
        focusOnPlayerButton("Playback details")
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text("The original file, untouched"))
        picture("details")

        // Close the panel and the controls, then leave.
        press(KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_BACK)
        see(By.text("Resume"))
        see(By.text("Start again"))
        picture("film-started")
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        playsFor(1)
        assertTrue("It started from the beginning instead of resuming", position() >= 15)
        leavePlayer()
        press(KeyEvent.KEYCODE_BACK)
        see(By.res("search"))
    }

    /** Plays something the server has to repackage or convert. */
    private fun watchFormat(name: String, finds: String) {
        chooseTab("Search")
        search(name, finds)
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        playsFor(3)
        picture("playing-${name.lowercase().replace(' ', '-')}")
        leavePlayer()
    }

    private fun lookAround() {
        chooseTab("Films")
        settle()
        picture("films")
        press(KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_DOWN)
        settle()
        picture("films-last-row")
        chooseTab("Shows")
        settle()
        picture("shows")
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.textStartsWith("Season 1"))
        settle()
        picture("show")
        press(KeyEvent.KEYCODE_BACK)
        chooseTab("Settings")
        see(By.textContains("not endorsed or certified by TMDB"))
        see(By.textContains("connected to server 0."))
        picture("settings")
        press(KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text("No newer version yet."))
        picture("settings-checked")
    }

    /** Someone asks for an account, and the admin whose TV this is lets them in from Settings. */
    private fun letSomeoneIn() {
        call("POST", "/signups", """{"username":"robin","displayName":"Robin","password":"demo-password"}""")
        chooseTab("Settings")
        see(By.textStartsWith("Robin (robin) is waiting"))
        picture("settings-waiting")
        press(KeyEvent.KEYCODE_DPAD_DOWN)
        focusOn("Approve Robin")
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.focused(true).hasDescendant(By.text("Switch who's watching")))
        assertEquals(1, callForList("/users", alex.token).let { users ->
            (0 until users.length()).count { users.getJSONObject(it).getString("username") == "robin" }
        })
    }

    private fun keepFavorites() {
        val nothing = By.text("Films and shows you add to your favorites appear here.")
        val add = "Add to favorites"
        val remove = "Remove from favorites"
        chooseTab("Favorites")
        see(nothing)
        picture("favorites-empty")

        chooseTab("Search")
        search("Orbit", finds = "Orbit of Two")
        holdOk()
        see(By.text(add))
        focusOn(add)
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text(remove))
        settle()
        picture("film-favorite")
        press(KeyEvent.KEYCODE_BACK)

        chooseTab("Shows")
        settle()
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text(add))
        settle()
        goUpTo(add)
        picture("show-favorite-button")
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text(remove))
        press(KeyEvent.KEYCODE_DPAD_DOWN)
        assertEquals("Down did not go back to the episodes", false, isFocused(remove))
        press(KeyEvent.KEYCODE_BACK)

        chooseTab("Favorites")
        see(By.desc("Orbit of Two"))
        settle()
        picture("favorites")
        val sams = callForList("/favorites", sam.token)
        assertEquals("Someone else's favorites changed", 0, sams.length())

        // The latest added comes first, so that is the show. Taking both out must leave something highlighted.
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text(remove))
        goUpTo(remove)
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text(add))
        press(KeyEvent.KEYCODE_BACK)
        see(By.focused(true).hasDescendant(By.desc("Orbit of Two")))
        holdOk()
        see(By.text(remove))
        focusOn(remove)
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text(add))
        press(KeyEvent.KEYCODE_BACK)
        see(nothing)
        assertTrue("The tab is not highlighted", isFocused("Favorites"))
    }

    private fun beWarned() {
        chooseTab("Shows")
        settle()
        holdOk()
        see(By.text("Episodes"))
        settle()
        picture("show-about")
        assertEquals("It warns someone who chose nothing", false, device.hasObject(By.textContains("DoesTheDogDie")))

        // Dogs, clowns, flashing lights and spiders, chosen as they would be on a phone.
        call("PUT", "/triggers", """{"topicIds":[153,201,202,203]}""", alex.token)
        launch()
        see(By.text("Keep watching"))
        chooseTab("Shows")
        settle()
        holdOk()
        see(By.text("A dog dies"))
        settle()
        picture("show-about-warnings")
        focusOn("Episodes")
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.textStartsWith("A dog dies · "))
        settle()
        picture("show-warnings")
        press(KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_BACK)

        chooseTab("Search")
        search("Lantern", finds = "The Lantern Keeper")
        holdOk()
        see(By.text("A dog dies"))
        settle()
        picture("film-warnings")
        focusOn("Content warnings")
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text("Around 42:10. Just before: The storm starts"))
        press(KeyEvent.KEYCODE_DPAD_DOWN)
        see(By.textContains("Heard but not seen"))
        picture("all-warnings")
        // Past both times, to the most helpful comment.
        press(KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_DOWN)
        see(By.textContains("about forty two minutes in"))
        settle()
        picture("all-warnings-comments")
        launch()
        see(By.text("Keep watching"))
        chooseTab("Search")
        search("Below", finds = "Below the Ice")
        holdOk()
        see(By.text("Not known. Nobody has voted."))
        settle()
        picture("film-warnings-unknown")

        // The made-up flashing lights start fifty seconds in, so the player says so straight away. Only from the
        // beginning: how far the first test got depends on how fast the TV is, and resuming could be past them.
        val found = call("GET", "/search?q=Lantern", token = alex.token)
        val lantern = found.getJSONArray("movies").getJSONObject(0).getString("id")
        call("PUT", "/items/$lantern/watched", """{"watched":false}""", alex.token)
        launch()
        see(By.text("Keep watching"))
        chooseTab("Search")
        search("Lantern", finds = "The Lantern Keeper")
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text("Around 0:50"))
        see(By.textStartsWith("Warning times are approximate."))
        picture("player-warnings")
        leavePlayer()
        call("PUT", "/triggers", """{"topicIds":[]}""", alex.token)
    }

    private fun chooseTogether() {
        chooseTab("Together")
        see(By.text("Films everyone swipes right on appear here."))
        picture("together-empty")

        swipeTogether(onlyAlexLikes = "Orbit of Two", matchedLast = "The Lantern Keeper")
        chooseTab("Home")
        chooseTab("Together")
        see(By.text("The Lantern Keeper"))
        settle()
        picture("together")
        assertEquals("It shows a film that only one person liked", false, device.hasObject(By.desc("Orbit of Two")))
        press(KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_DOWN)
        settle()
        picture("together-next-row")

        press(KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_CENTER)
        playsFor(1)
        leavePlayer()
        // A thumbnail's spoken name is read as something inside it, not as part of the highlighted thing itself.
        see(By.focused(true).hasDescendant(By.desc("The Lantern Keeper")))
    }

    /** Both people swipe through every film, as they would on their phones. */
    private fun swipeTogether(onlyAlexLikes: String, matchedLast: String) {
        val group = call("POST", "/groups", """{"name":"Us"}""", alex.token).getString("id")
        call("POST", "/groups/$group/invitations", """{"username":"sam"}""", alex.token)
        call("POST", "/groups/$group/accept", "{}", sam.token)
        val round = call("POST", "/swipe/rounds", """{"groupId":"$group"}""", alex.token).getString("id")
        val cards = call("GET", "/swipe/rounds/$round/cards?limit=50", token = alex.token).getJSONArray("cards")
        val films = (0 until cards.length()).map(cards::getJSONObject).sortedBy { it.getString("title") == matchedLast }
        for (film in films) {
            val vote = "/swipe/rounds/$round/votes/${film.getString("id")}"
            call("PUT", vote, """{"like":true}""", alex.token)
            call("PUT", vote, """{"like":${film.getString("title") != onlyAlexLikes}}""", sam.token)
        }
    }

    private fun askWhoIsWatching() {
        chooseTab("Settings")
        see(By.text("Sign out"))
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text("Add someone"))
        see(By.text("Us"))
        picture("who")
        // To the group, which the TV then stays on when it is opened again.
        press(KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text("Home"))
        chooseTab("Settings")
        see(By.textStartsWith("Watching as Us"))
        picture("watching-as-group")
        launch()
        see(By.text("Home"))
        chooseTab("Settings")
        see(By.textStartsWith("Watching as Us"))

        // Back to Alex, which the next test expects.
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text("Add someone"))
        see(By.text("Us"))
        press(KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text("Keep watching"))
    }

    /**
     * Run by itself, after the test above and with a newer version on the server. Once the app has been allowed to
     * install updates, Android must not ask anything more.
     */
    @Test
    fun updatesItself() {
        val before = installedVersion()
        launch()
        see(By.text("A new version is ready"))
        see(By.focused(true).hasDescendant(By.text("Update now")))
        picture("update")

        press(KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text("Keep watching"))
        chooseTab("Settings")
        see(By.text("Update to the new version"))
        picture("update-in-settings")
        press(KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text("Update now"))

        press(KeyEvent.KEYCODE_DPAD_CENTER)
        see(By.text("Allow updates on this TV"))
        picture("update-allow")
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        settle()
        picture("update-allow-settings")
        repeat(20) { if (!isFocused("GhiniStreamy")) press(KeyEvent.KEYCODE_DPAD_DOWN) }
        press(KeyEvent.KEYCODE_DPAD_CENTER)
        settle()
        picture("update-allowed")

        // Nothing is pressed after this.
        device.pressKeyCode(KeyEvent.KEYCODE_BACK)
        Thread.sleep(150)
        picture("updating")
        val deadline = System.currentTimeMillis() + 60_000
        while (installedVersion() == before) {
            if (System.currentTimeMillis() > deadline) {
                picture("failed-update")
                throw AssertionError("It is still version $before")
            }
            Thread.sleep(500)
        }
        settle()
        picture("after-update")
        assertEquals(before + 1, installedVersion())

        launch()
        see(By.text("Keep watching"))
        assertEquals("It offers the version it already is", false, device.hasObject(By.text("Update now")))
    }

    private fun installedVersion(): Int =
        Regex("versionCode=(\\d+)").find(device.executeShellCommand("dumpsys package com.ghinistreamy.tv"))!!
            .groupValues[1].toInt()

    // --- What a person can do ---

    private fun launch() {
        device.executeShellCommand("am start -S -W -n com.ghinistreamy.tv/.MainActivity")
    }

    private fun press(vararg keys: Int) = keys.forEach {
        device.pressKeyCode(it)
        device.waitForIdle(1_000)
        Thread.sleep(250)
        assertNotNull("Nothing is highlighted after ${KeyEvent.keyCodeToString(it)}", see(By.focused(true)))
    }

    private fun holdOk() {
        device.executeShellCommand("input keyevent --longpress KEYCODE_DPAD_CENTER")
    }

    private fun type(text: String) {
        device.executeShellCommand("input text ${text.replace(" ", "%s")}")
        Thread.sleep(500)
    }

    private fun chooseTab(name: String) {
        repeat(12) { if (tabs.none(::isFocused)) press(KeyEvent.KEYCODE_DPAD_UP) }
        focusOn(name)
        press(KeyEvent.KEYCODE_DPAD_CENTER)
    }

    private fun search(text: String, finds: String) {
        see(By.res("search").focused(true))
        repeat(30) { device.pressKeyCode(KeyEvent.KEYCODE_DEL) }
        type(text)
        see(By.text(finds))
        // The keyboard's own search button, which goes on to the results.
        press(KeyEvent.KEYCODE_ENTER)
    }

    /** Moves right, then left, until the words are highlighted. */
    private fun focusOn(words: String) {
        for (key in listOf(KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_LEFT)) {
            // One more look than there are steps, to see where the last step went.
            repeat(longestRow) {
                if (isFocused(words)) return
                press(key)
                // What the test can read lags a little behind the screen.
                Thread.sleep(400)
            }
        }
        throw AssertionError("Could not highlight \"$words\"")
    }

    /** From the episodes up to the show's own buttons, and then along to the one wanted. */
    private fun goUpTo(button: String) {
        repeat(6) { if (!isFocused(button) && !isFocused("About")) press(KeyEvent.KEYCODE_DPAD_UP) }
        focusOn(button)
    }

    /** Down shows the controls if they have hidden themselves, then goes from the time line to the buttons. */
    private fun focusOnPlayerButton(name: String) {
        repeat(6) { if (playerButtons.none(::isFocused)) press(KeyEvent.KEYCODE_DPAD_DOWN) }
        focusOn(name)
    }

    private fun isFocused(words: String): Boolean {
        forgetWhatWasRead()
        return device.hasObject(By.focused(true).hasDescendant(By.text(words))) ||
            device.hasObject(By.focused(true).text(words))
    }

    /** Android keeps a copy of the screen for tests, which can go on saying that the previous button is highlighted. */
    private fun forgetWhatWasRead() {
        if (Build.VERSION.SDK_INT >= 34) instrumentation.uiAutomation.clearCache()
    }

    private fun showControls() {
        if (!device.hasObject(By.res("position"))) press(KeyEvent.KEYCODE_DPAD_UP)
    }

    private fun position(): Int {
        showControls()
        val (hours, minutes, seconds) = see(By.res("position")).text.split(':').map(String::toInt)
        return hours * 3600 + minutes * 60 + seconds
    }

    private fun playsFor(seconds: Int) {
        see(By.res("position"), timeout = 60_000)
        val start = position()
        val deadline = System.currentTimeMillis() + 60_000
        while (position() < start + seconds) {
            if (System.currentTimeMillis() > deadline) {
                picture("stuck")
                focusOnPlayerButton("Playback details")
                press(KeyEvent.KEYCODE_DPAD_CENTER)
                picture("stuck-details")
                throw AssertionError("The film is not moving. It is still at $start seconds.")
            }
            Thread.sleep(500)
        }
    }

    private fun leavePlayer() {
        repeat(3) {
            if (device.hasObject(By.res("film"))) press(KeyEvent.KEYCODE_BACK)
        }
        assertEquals("Back did not leave the film", false, device.hasObject(By.res("film")))
    }

    private fun see(what: BySelector, timeout: Long = 20_000): UiObject2 {
        val found = device.wait(Until.findObject(what), timeout)
        if (found == null) {
            throw AssertionError("Not on the screen: $what")
        }
        return found
    }

    /** Artwork fades in. */
    private fun settle() = Thread.sleep(2_000)

    private fun picture(name: String) {
        device.takeScreenshot(File(pictures, "%02d-%s.png".format(++pictureCount, name)))
    }

    private class Person(val id: String, val token: String)

    private fun signIn(username: String): Person {
        val answer = call("POST", "/auth/login", """{"username":"$username","password":"demo-password","client":"tv"}""")
        return Person(answer.getJSONObject("user").getString("id"), answer.getString("token"))
    }

    private fun call(method: String, path: String, body: String? = null, token: String? = null) =
        JSONObject(request(method, path, body, token))

    private fun callForList(path: String, token: String) = JSONArray(request("GET", path, null, token))

    private fun request(method: String, path: String, body: String?, token: String?): String {
        val connection = URL(server + path).openConnection() as HttpURLConnection
        connection.requestMethod = method
        if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
        if (body != null) {
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            connection.outputStream.use { it.write(body.toByteArray()) }
        }
        return connection.inputStream.bufferedReader().readText()
    }

    private companion object {
        val playerButtons = listOf("Pause", "Play", "Sound", "Subtitles", "Next episode", "Playback details")
        val tabs = listOf("Home", "Films", "Shows", "Favorites", "Together", "Search", "Settings")
        val longestRow = maxOf(tabs.size, playerButtons.size)
    }
}
