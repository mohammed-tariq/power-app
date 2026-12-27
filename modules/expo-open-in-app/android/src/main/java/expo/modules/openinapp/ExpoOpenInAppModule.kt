package expo.modules.openinapp

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Opens a link in one specific app (e.g. a mail.google.com link in the Gmail app rather than the
 * browser). React Native's Linking can't name the app. Returns false when that app can't open it.
 */
class ExpoOpenInAppModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ExpoOpenInApp")

    Function("openUrlInPackage") { url: String, packageName: String ->
      val context = appContext.currentActivity ?: appContext.reactContext ?: return@Function false
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(packageName)
      if (appContext.currentActivity == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        context.startActivity(intent)
        true
      } catch (e: ActivityNotFoundException) {
        false
      } catch (e: SecurityException) {
        false
      }
    }
  }
}
