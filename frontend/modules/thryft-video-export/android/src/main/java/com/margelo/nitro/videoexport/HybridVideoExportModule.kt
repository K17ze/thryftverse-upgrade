//
//  HybridVideoExportModule.kt
//  thryft-video-export
//
//  Media3 Transformer implementation of the `VideoExportModule`
//  HybridObject. Registered under the Nitro name "VideoExportModule" via
//  the generated `ThryftVideoExportOnLoad` — `getVideoExportModule()` on
//  the JS side resolves this instance.
//
//  Execution paths (see VideoExportRequestAnalysis.kt):
//    remux     → MediaExtractor + MediaMuxer stream copy (no decode)
//    transcode → EditedMediaItem clipping + SpeedChangeEffect
//    compose   → EditedMediaItemSequence + OverlayEffect + Presentation
//
//  Cancellation + progress key off `sessionId` — the registry survives
//  JS-side teardown, so an export keeps running even if the JS caller's
//  promise is dropped.
//

package com.margelo.nitro.videoexport

import com.margelo.nitro.NitroModules
import com.margelo.nitro.core.Promise

class HybridVideoExportModule : HybridVideoExportModuleSpec() {

  private val registry = VideoExportSessionRegistry()

  override fun isAvailable(): Boolean {
    // Media3 Transformer is bundled with the module — availability gates on
    // the module being linked, which `isVideoExportAvailable()` on the JS
    // side already checks via `NitroModules.hasHybridObject`.
    return NitroModules.applicationContext != null
  }

  override fun exportVideo(request: VideoExportRequest): Promise<VideoExportResult> {
    val session = VideoExportSession(request.sessionId)
    if (!registry.register(session)) {
      return Promise.async {
        throw VideoExportException.invalidInput("An export with this session ID is already running.")
      }
    }
    return Promise.async {
      try {
        val context = NitroModules.applicationContext
          ?: throw VideoExportException.unsupported("No application context.")
        val analysed = VideoExportRequestAnalysis.analyse(request)
        val result = VideoExportPipeline.export(context, analysed, session)
        if (session.cancelled.get()) {
          // A cancellation that arrives after the pipeline finished is still a
          // cancellation: the caller asked to stop, so no file is handed over
          // and none is left behind. The pipeline checks the same flag between
          // its phases to avoid doing work it will throw away; this is the
          // point where the promise is settled, so it is where the invariant
          // ("a cancelled export produces nothing") is guaranteed.
          session.outputFile?.delete()
          throw VideoExportException.cancelled()
        }
        result
      } finally {
        registry.unregister(session)
      }
    }
  }

  override fun cancelExport(sessionId: String) {
    registry.sessionFor(sessionId)?.cancel()
  }

  override fun getExportProgress(sessionId: String): Double {
    return registry.sessionFor(sessionId)?.progress ?: 0.0
  }
}
