package com.margelo.nitro.videoexport

import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicInteger
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class VideoExportSessionTest {
  @Test fun duplicateSessionCannotReplaceOrUnregisterActiveExport() {
    val registry = VideoExportSessionRegistry()
    val active = VideoExportSession("same")
    val duplicate = VideoExportSession("same")
    assertTrue(registry.register(active))
    assertFalse(registry.register(duplicate))
    registry.unregister(duplicate)
    assertSame(active, registry.sessionFor("same"))
    registry.unregister(active)
    assertTrue(registry.register(duplicate))
  }

  @Test fun concurrentDuplicateRegistrationHasOneOwner() {
    val registry = VideoExportSessionRegistry()
    val start = CountDownLatch(1)
    val successes = AtomicInteger()
    val threads = (0 until 32).map {
      Thread {
        start.await()
        if (registry.register(VideoExportSession("same"))) successes.incrementAndGet()
      }.also { it.start() }
    }
    start.countDown()
    threads.forEach { it.join() }
    assertEquals(1, successes.get())
  }
  @Test fun cancellationBeforeRegistrationRunsAction() {
    val session = VideoExportSession("before")
    val calls = AtomicInteger()
    session.cancel()
    session.installCancelAction { calls.incrementAndGet() }
    session.cancel()
    assertEquals(1, calls.get())
  }

  @Test fun cancellationAfterRegistrationRunsActionOnce() {
    val session = VideoExportSession("after")
    val calls = AtomicInteger()
    session.installCancelAction { calls.incrementAndGet() }
    session.cancel()
    session.cancel()
    assertEquals(1, calls.get())
  }

  @Test fun completedEncodeClearsItsCancellationAction() {
    val session = VideoExportSession("complete")
    val calls = AtomicInteger()
    session.installCancelAction { calls.incrementAndGet() }
    session.clearCancelAction()
    session.cancel()
    assertEquals(0, calls.get())
  }

  @Test fun concurrentRegistrationAndCancellationDoNotLoseOrDuplicateAction() {
    repeat(1000) {
      val session = VideoExportSession("race")
      val calls = AtomicInteger()
      val start = CountDownLatch(1)
      val register = Thread {
        start.await()
        session.installCancelAction { calls.incrementAndGet() }
      }
      val cancel = Thread { start.await(); session.cancel() }
      register.start()
      cancel.start()
      start.countDown()
      register.join()
      cancel.join()
      assertEquals(1, calls.get())
    }
  }
}
