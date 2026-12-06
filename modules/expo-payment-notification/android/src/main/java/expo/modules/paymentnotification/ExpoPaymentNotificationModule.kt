package expo.modules.paymentnotification

import android.content.ComponentName
import android.content.Intent
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ExpoPaymentNotificationModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ExpoPaymentNotification")

    AsyncFunction("isListenerEnabled") {
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      val cn = ComponentName(ctx, PaymentNotificationListenerService::class.java)
      val flat = Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners")
        ?: return@AsyncFunction false
      val flatStr = flat.trim()
      flatStr.contains(cn.flattenToString()) ||
        flatStr.contains("PaymentNotificationListenerService") ||
        flatStr.contains(ctx.packageName)
    }

    Function("setAlertsEnabled") { on: Boolean ->
      val ctx = appContext.reactContext ?: return@Function null
      PaymentAlerts.setEnabled(ctx, on)
      null
    }

    // Battery optimisation: OnePlus/OxygenOS holds back alarms for optimised apps, so reminders need an exemption.
    Function("isIgnoringBatteryOptimizations") {
      val ctx = appContext.reactContext ?: return@Function false
      val pm = ctx.getSystemService(android.content.Context.POWER_SERVICE) as android.os.PowerManager
      pm.isIgnoringBatteryOptimizations(ctx.packageName)
    }

    Function("requestIgnoreBatteryOptimizations") {
      val ctx = appContext.reactContext ?: return@Function null
      val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, android.net.Uri.parse("package:${ctx.packageName}"))
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      ctx.startActivity(intent)
      null
    }

    Function("dismissAlert") { id: Int ->
      val ctx = appContext.reactContext ?: return@Function null
      androidx.core.app.NotificationManagerCompat.from(ctx).cancel(id)
      null
    }

    Function("openNotificationListenerSettings") {
      val ctx = appContext.reactContext ?: return@Function null
      val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      ctx.startActivity(intent)
      null
    }
  }
}
