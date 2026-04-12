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

    Function("openNotificationListenerSettings") {
      val ctx = appContext.reactContext ?: return@Function
      val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      ctx.startActivity(intent)
    }
  }
}
