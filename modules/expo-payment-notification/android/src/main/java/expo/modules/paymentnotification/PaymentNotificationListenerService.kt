package expo.modules.paymentnotification

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext

/**
 * Forwards likely payment / wallet notifications to JS via [ReactContext.emitDeviceEvent].
 * User must enable this app in system Notification access settings.
 */
class PaymentNotificationListenerService : NotificationListenerService() {

  override fun onNotificationPosted(sbn: StatusBarNotification) {
    val pkg = sbn.packageName ?: return
    if (!isLikelyPaymentRelated(pkg)) return

    val extras = sbn.notification.extras
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
    val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString() ?: ""
    val big = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString() ?: ""
    val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.joinToString("\n") ?: ""
    val combined = listOf(title, text, big, lines).filter { it.isNotBlank() }.joinToString(" ").trim()
    if (combined.isEmpty()) return

    val reactContext = getReactContext() ?: return
    val map = Arguments.createMap()
    map.putString("packageName", pkg)
    map.putString("title", title)
    map.putString("text", text)
    map.putString("combinedText", combined)
    reactContext.emitDeviceEvent("paymentNotification", map)
  }

  private fun getReactContext(): ReactContext? {
    val app = application as? ReactApplication ?: return null
    app.reactHost?.currentReactContext?.let { return it }
    @Suppress("DEPRECATION")
    return app.reactNativeHost.reactInstanceManager.currentReactContext
  }

  private fun isLikelyPaymentRelated(pkg: String): Boolean {
    val p = pkg.lowercase()
    return p.contains("wallet") ||
      p.contains("google.android.apps.nfc") ||
      p.contains("google.android.apps.wallet") ||
      p.contains("gpay")
  }
}
