package dev.openradio.android.playback

import android.media.AudioManager
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Covers [audioFocusActionFor], the policy that stops the radio from resuming
 * by itself after a permanent focus loss (Android Auto / Bluetooth disconnect).
 */
class AppPlayerFocusTest {
    @Test
    fun `permanent loss pauses playing audio and never auto resumes`() {
        assertEquals(
            AudioFocusAction(pause = true, autoResume = false),
            audioFocusActionFor(AudioManager.AUDIOFOCUS_LOSS, playWhenReady = true),
        )
    }

    @Test
    fun `permanent loss leaves an already paused player alone`() {
        assertEquals(
            AudioFocusAction(pause = false, autoResume = false),
            audioFocusActionFor(AudioManager.AUDIOFOCUS_LOSS, playWhenReady = false),
        )
    }

    @Test
    fun `transient loss pauses and resumes once focus returns`() {
        assertEquals(
            AudioFocusAction(pause = true, autoResume = true),
            audioFocusActionFor(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT, playWhenReady = true),
        )
    }

    @Test
    fun `transient loss keeps a user pause`() {
        assertEquals(
            AudioFocusAction(pause = false, autoResume = false),
            audioFocusActionFor(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT, playWhenReady = false),
        )
    }

    @Test
    fun `ducking and gains do not pause playback`() {
        val focusChanges =
            listOf(
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK,
                AudioManager.AUDIOFOCUS_GAIN,
                AudioManager.AUDIOFOCUS_GAIN_TRANSIENT,
            )
        for (focusChange in focusChanges) {
            assertEquals(
                "focus change $focusChange",
                AudioFocusAction(pause = false, autoResume = false),
                audioFocusActionFor(focusChange, playWhenReady = true),
            )
        }
    }
}
