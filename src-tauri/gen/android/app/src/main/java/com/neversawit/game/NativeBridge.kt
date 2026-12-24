package com.neversawit.game

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.util.Base64
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException
import org.json.JSONException
import org.json.JSONObject

/** `window.NeverSawItNative` in the page. Typed on the other side in `src/native/share.ts`. */
class NativeBridge(private val activity: MainActivity) {

  /** Takes `{title,text,url,imageBase64}`. Returns false if nothing could be offered to share. Runs off the UI thread. */
  @JavascriptInterface
  fun share(json: String): Boolean {
    try {
      val args = JSONObject(json)
      val title = args.optString("title")
      val body = listOf(args.optString("text"), args.optString("url")).filter { it.isNotEmpty() }.joinToString("\n")
      val image = args.optString("imageBase64")

      val send = Intent(Intent.ACTION_SEND)
      if (title.isNotEmpty()) {
        send.putExtra(Intent.EXTRA_TITLE, title)
        send.putExtra(Intent.EXTRA_SUBJECT, title)
      }
      if (body.isNotEmpty()) send.putExtra(Intent.EXTRA_TEXT, body)
      if (image.isNotEmpty()) {
        val bytes = Base64.decode(image, Base64.DEFAULT)
        val png = bytes.size > 1 && bytes[0] == 0x89.toByte()
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", write(bytes, png))
        send.type = if (png) "image/png" else "image/jpeg"
        send.putExtra(Intent.EXTRA_STREAM, uri)
        // The chooser previews the picture, and only ClipData carries the read grant to it.
        send.clipData = ClipData.newRawUri(title, uri)
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      } else {
        if (body.isEmpty()) return false
        send.type = "text/plain"
      }

      val chooser = Intent.createChooser(send, title.ifEmpty { null })
      activity.runOnUiThread {
        try {
          activity.startActivity(chooser)
        } catch (e: ActivityNotFoundException) {
          Logger.warn("No app can receive the share: ${e.message}")
        }
      }
      return true
    } catch (e: JSONException) {
      Logger.warn("Bad share payload: ${e.message}")
    } catch (e: IllegalArgumentException) {
      Logger.warn("Bad share image: ${e.message}")
    } catch (e: IOException) {
      Logger.warn("Could not write share image: ${e.message}")
    }
    return false
  }

  @JavascriptInterface
  fun setFighting(on: Boolean) = activity.setFighting(on)

  private fun write(bytes: ByteArray, png: Boolean): File {
    val dir = File(activity.cacheDir, "share").apply { mkdirs() }
    // The receiving app may still be reading the last one, so only clear out old front pages.
    val hourAgo = System.currentTimeMillis() - 3_600_000
    dir.listFiles()?.filter { it.lastModified() < hourAgo }?.forEach { it.delete() }
    val file = File(dir, "never-saw-it-${System.currentTimeMillis()}.${if (png) "png" else "jpg"}")
    file.writeBytes(bytes)
    return file
  }
}
