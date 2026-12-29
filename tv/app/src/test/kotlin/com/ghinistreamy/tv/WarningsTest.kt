package com.ghinistreamy.tv

import com.ghinistreamy.tv.data.Moment
import com.ghinistreamy.tv.data.TitleWarnings
import com.ghinistreamy.tv.data.Warning
import com.ghinistreamy.tv.data.WarningComment
import com.ghinistreamy.tv.ui.WarningDetail
import com.ghinistreamy.tv.ui.details
import com.ghinistreamy.tv.ui.mark
import com.ghinistreamy.tv.ui.summary
import com.ghinistreamy.tv.ui.votes
import com.ghinistreamy.tv.ui.wasChecked
import com.ghinistreamy.tv.ui.words
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class WarningsTest {
    private fun warning(name: String, answer: String) = Warning(name.hashCode(), name, answer, yesVotes = 2, noVotes = 8)

    @Test
    fun `only a no looks calm`() {
        assertNull(warning("Dogs", "no").mark)
        assertEquals("!", warning("Dogs", "yes").mark)
        for (answer in listOf("unclear", "unknown", "something new")) assertEquals("?", warning("Dogs", answer).mark)
        assertEquals("Not known. Nobody has voted.", warning("Dogs", "something new").votes())
        assertFalse(TitleWarnings("unavailable", warnings = emptyList()).wasChecked)
        assertFalse(TitleWarnings("something new", warnings = emptyList()).wasChecked)
    }

    @Test
    fun `a summary names every yes and counts the rest`() {
        val warnings = listOf("A", "B", "C").map { warning(it, "yes") } +
            warning("D", "unclear") + listOf("E", "F", "G").map { warning(it, "unknown") }
        assertEquals("A, B, C · Not clear: D · Not known: 3 of your warnings", warnings.summary())
    }

    @Test
    fun `moments say when`() {
        assertEquals("Around 42:10", Moment(seconds = 2530).words())
        assertEquals("Around 1:10:05 to 1:12:00", Moment(seconds = 4205, untilSeconds = 4320).words())
        assertEquals("S1 E3, around 21:00", Moment(1, 3, 1260).words())
        assertEquals("S2 E1", Moment(2, 1).words())
    }

    @Test
    fun `comments are shown with or without a time`() {
        val warning = warning("Dogs", "yes").copy(
            moments = listOf(Moment(seconds = 2530, cue = "A storm", comment = "Heard only"), Moment(2, 1)),
            comments = listOf(WarningComment("An hour in"), WarningComment("It lives", saysNo = true, seasonNumber = 2)),
        )
        val expected = listOf(
            WarningDetail("Around 42:10. Just before: A storm", "Heard only"),
            WarningDetail("S2 E1", null),
            WarningDetail(null, "An hour in"),
            WarningDetail("Season 2. From someone who voted no", "It lives"),
        )
        assertEquals(expected, warning.details())
        assertEquals(emptyList<WarningDetail>(), warning("Dogs", "yes").details())
    }
}
