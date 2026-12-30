package com.ghinistreamy.tv

import com.ghinistreamy.tv.data.WarningMark
import com.ghinistreamy.tv.ui.dueAt
import org.junit.Assert.assertEquals
import org.junit.Test

class PlayerWarningsTest {
    @Test
    fun `a warning is due from two minutes ahead until it is over`() {
        val single = WarningMark("A dog dies", 600)
        val range = WarningMark("There are spiders", 900, 1000)
        val marks = listOf(single, range)
        assertEquals(emptyList<WarningMark>(), marks.dueAt(479))
        assertEquals(listOf(single), marks.dueAt(480))
        assertEquals(listOf(single), marks.dueAt(630))
        assertEquals(emptyList<WarningMark>(), marks.dueAt(631))
        assertEquals(listOf(range), marks.dueAt(1000))
    }
}
