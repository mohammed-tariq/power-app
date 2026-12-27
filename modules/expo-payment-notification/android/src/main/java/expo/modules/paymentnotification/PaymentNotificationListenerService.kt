package expo.modules.paymentnotification

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Watches bank, wallet and SMS notifications. When one reads like a purchase ("AED 72.98 ... at CARREFOUR"),
 * Sabr posts its own "Log it?" notification that opens the quick-add sheet. Works with the app closed.
 * The user must allow Sabr in Android's Notification access settings. Nothing leaves the phone.
 */
class PaymentNotificationListenerService : NotificationListenerService() {

  override fun onNotificationPosted(sbn: StatusBarNotification) {
    val pkg = sbn.packageName ?: return
    if (pkg == packageName || !isCandidate(pkg)) return

    val extras = sbn.notification.extras
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
    val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString() ?: ""
    val big = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString() ?: ""
    val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.joinToString("\n") ?: ""
    val body = listOf(if (big.length > text.length) big else text, lines).filter { it.isNotBlank() }.joinToString(" ").trim()
    if (body.isEmpty() && title.isEmpty()) return

    // Balances, credits and debits are kept for the app even when "Log it?" alerts are off.
    MoneyTexts.keep(this, "$pkg|$title", "$title $body".trim())
    if (!PaymentAlerts.isEnabled(this)) return

    val isWallet = pkg.contains("wallet") || pkg.contains("nfc") || pkg.contains("gpay")
    val payment = PaymentParser.parse("$title $body", if (isWallet) title else null) ?: return
    if (PaymentAlerts.isDuplicate(payment)) return
    PaymentAlerts.post(this, payment)
  }

  private fun isCandidate(pkg: String): Boolean {
    val p = pkg.lowercase()
    return CANDIDATES.any { p.contains(it) }
  }

  companion object {
    /** Wallets, SMS apps (bank SMS alerts) and the user's bank apps. */
    private val CANDIDATES = listOf(
      "wallet", "gpay", "google.android.apps.nfc", "messaging", "mms", "sms",
      "emiratesnbd", "enbd", "emiratesislamic", "adcb", "mashreq", "hdfc", "icici", "bank",
    )
  }
}
