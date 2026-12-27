package expo.modules.paymentnotification

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Bank alerts that mention balances, credits or debits, kept on the phone until Sabr next opens.
 * The app reads them to update account balances (Net worth), spot salary credits and recurring charges.
 */
object MoneyTexts {
  private const val PREFS = "ihsan_money_texts"
  private const val KEY = "queue"
  private const val MAX = 300
  private val MONEY = Regex("(?i)\\b(bal|balance|credited|debited|salary|purchase|spent|aed|inr|rs\\.?)\\b|₹")

  fun keep(ctx: Context, source: String, text: String) {
    if (!MONEY.containsMatchIn(text)) return
    val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    synchronized(this) {
      val arr = try { JSONArray(prefs.getString(KEY, "[]")) } catch (e: Exception) { JSONArray() }
      // The same alert is often re-posted (updates, SMS + app push): skip an identical text within 10 minutes.
      val now = System.currentTimeMillis()
      for (i in 0 until arr.length()) {
        val o = arr.optJSONObject(i) ?: continue
        if (o.optString("text") == text && now - o.optLong("at") < 600_000) return
      }
      arr.put(JSONObject().put("at", now).put("src", source).put("text", text))
      val trimmed = JSONArray()
      val start = maxOf(0, arr.length() - MAX)
      for (i in start until arr.length()) trimmed.put(arr.get(i))
      prefs.edit().putString(KEY, trimmed.toString()).apply()
    }
  }

  /** Everything kept so far, as a JSON array; the queue is emptied. */
  fun drain(ctx: Context): String {
    val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    synchronized(this) {
      val out = prefs.getString(KEY, "[]") ?: "[]"
      prefs.edit().putString(KEY, "[]").apply()
      return out
    }
  }
}
