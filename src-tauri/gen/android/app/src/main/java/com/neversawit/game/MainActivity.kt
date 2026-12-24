package com.neversawit.game

import android.graphics.Color
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : TauriActivity() {
  // wry would finish the activity at the end of the history. We never want back to end a fight.
  override val handleBackNavigation: Boolean = false

  private var webView: WebView? = null
  private var fighting = false

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      window.attributes = window.attributes.apply {
        layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
      }
    }
    hideBars()

    // An immersive window is not resized for the keyboard, so make room for it here (room code, name).
    ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { view, insets ->
      view.setPadding(0, 0, 0, insets.getInsets(WindowInsetsCompat.Type.ime()).bottom)
      WindowInsetsCompat.Builder(insets).setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE).build()
    }

    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() = onBack()
    })
  }

  override fun onWebViewCreate(webView: WebView) {
    this.webView = webView
    webView.setBackgroundColor(Color.BLACK)
    webView.overScrollMode = View.OVER_SCROLL_NEVER
    webView.isVerticalScrollBarEnabled = false
    webView.isHorizontalScrollBarEnabled = false
    webView.settings.setSupportZoom(false)
    // The system font-size setting would otherwise scale the poster type out of its frame.
    webView.settings.textZoom = 100
    webView.addJavascriptInterface(NativeBridge(this), "NeverSawItNative")
    webView.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> applyEdgeGestures() }
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) hideBars()
  }

  /** During a fight a slip that starts at the screen edge must not be taken for the system back gesture. */
  fun setFighting(on: Boolean) = runOnUiThread {
    fighting = on
    applyEdgeGestures()
  }

  private fun applyEdgeGestures() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    val view = webView ?: return
    view.systemGestureExclusionRects = if (fighting) listOf(Rect(0, 0, view.width, view.height)) else emptyList()
  }

  /** The page decides first, then its history (popstate), and only then do we step aside, still running. */
  private fun onBack() {
    val view = webView
    if (view == null) {
      moveTaskToBack(true)
      return
    }
    view.evaluateJavascript("!!(window.__nsiBack && window.__nsiBack())") { handled ->
      when {
        handled == "true" -> Unit
        view.canGoBack() -> view.goBack()
        else -> moveTaskToBack(true)
      }
    }
  }

  private fun hideBars() {
    WindowInsetsControllerCompat(window, window.decorView).apply {
      systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      hide(WindowInsetsCompat.Type.systemBars())
    }
  }
}
