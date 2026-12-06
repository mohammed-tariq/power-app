package expo.modules.paymentnotification

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.util.Locale

/** Posts the "Log AED 72.98 at Carrefour?" notification and remembers whether it's switched on. */
object PaymentAlerts {
  private const val PREFS = "ihsan_payment_alerts"
  private const val CHANNEL = "payments"
  const val EXTRA_ID = "notification_id"

  private var lastKey: String? = null
  private var lastAt = 0L

  fun isEnabled(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("enabled", true)

  fun setEnabled(ctx: Context, on: Boolean) {
    ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("enabled", on).apply()
  }

  /** Banks often send the same purchase as an app push and an SMS: one alert per amount within 3 minutes. */
  @Synchronized
  fun isDuplicate(p: Payment): Boolean {
    val key = "${p.currency}|${p.amount}"
    val now = System.currentTimeMillis()
    val dup = key == lastKey && now - lastAt < 3 * 60_000
    lastKey = key
    lastAt = now
    return dup
  }

  fun post(ctx: Context, p: Payment) {
    val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL, "Payments spotted", NotificationManager.IMPORTANCE_HIGH).apply {
          description = "A purchase in a bank or wallet alert, ready to log"
        },
      )
    }
    val id = (System.currentTimeMillis() % Int.MAX_VALUE).toInt()
    val amount = if (p.amount % 1.0 == 0.0) String.format(Locale.US, "%,.0f", p.amount) else String.format(Locale.US, "%,.2f", p.amount)
    val label = "${p.currency} $amount"

    val uri = Uri.Builder().scheme("ihsan").authority("quick-add")
      .appendQueryParameter("amount", p.amount.toString())
      .appendQueryParameter("currency", p.currency)
      .appendQueryParameter("nid", id.toString())
      .apply { p.merchant?.let { appendQueryParameter("title", it) } }
      .build()
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val open = PendingIntent.getActivity(
      ctx, id,
      Intent(Intent.ACTION_VIEW, uri).setPackage(ctx.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
      flags,
    )
    val ignore = PendingIntent.getBroadcast(
      ctx, id,
      Intent(ctx, PaymentDismissReceiver::class.java).putExtra(EXTRA_ID, id),
      flags,
    )
    val icon = ctx.resources.getIdentifier("notification_icon", "drawable", ctx.packageName).takeIf { it != 0 }
      ?: ctx.applicationInfo.icon

    val n = NotificationCompat.Builder(ctx, CHANNEL)
      .setSmallIcon(icon)
      .setContentTitle(if (p.merchant != null) "Spent $label at ${p.merchant}?" else "Spent $label?")
      .setContentText("Log it in Money")
      .setContentIntent(open)
      .setAutoCancel(true)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .addAction(0, "Log it", open)
      .addAction(0, "Ignore", ignore)
      .build()
    try {
      NotificationManagerCompat.from(ctx).notify(id, n)
    } catch (_: SecurityException) {
      // Notification permission not granted yet.
    }
  }
}

/** "Ignore" on the payment notification: just closes it. */
class PaymentDismissReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.getIntExtra(PaymentAlerts.EXTRA_ID, -1)
    if (id != -1) NotificationManagerCompat.from(context).cancel(id)
  }
}
