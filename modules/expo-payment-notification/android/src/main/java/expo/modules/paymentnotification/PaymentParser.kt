package expo.modules.paymentnotification

data class Payment(val amount: Double, val currency: String, val merchant: String?)

/** Reads a purchase out of a bank / wallet / SMS alert; null for anything that isn't money going out. */
object PaymentParser {
  private val SKIP = Regex(
    "\\b(otp|one[- ]time|verification code|passcode|credited|received|refund|reversal|reversed|cashback|declined|failed|insufficient|due date|statement|minimum (amount|payment) due)\\b",
    RegexOption.IGNORE_CASE,
  )
  private val SPEND = Regex(
    "\\b(purchase|purchased|spent|debited|debit|paid|payment of|transaction of|txn|withdrawn|withdrawal|charged|was used|used for|card ending)\\b",
    RegexOption.IGNORE_CASE,
  )
  private const val NUM = "([0-9]{1,3}(?:,[0-9]{2,3})*(?:\\.[0-9]{1,2})?|[0-9]+(?:\\.[0-9]{1,2})?)"
  private const val CUR = "(AED|INR|Rs\\.?|₹|USD|EUR|GBP|SAR)"
  private val CUR_FIRST = Regex("$CUR\\s?$NUM", RegexOption.IGNORE_CASE)
  private val NUM_FIRST = Regex("$NUM\\s?(AED|INR|USD|EUR|GBP|SAR)\\b", RegexOption.IGNORE_CASE)
  private val MERCHANT = Regex(
    "\\b(?:at|to|@)\\s+([A-Za-z0-9][A-Za-z0-9&'._\\- ]{1,40}?)(?=\\s+(?:on|using|via|with|for|from|ref|avl|available|card|is|was|has|dated)\\b|[.,;:]|\\s*$)",
    RegexOption.IGNORE_CASE,
  )

  fun parse(text: String, walletTitle: String?): Payment? {
    val t = text.replace(' ', ' ').trim()
    if (t.isEmpty() || SKIP.containsMatchIn(t)) return null
    if (walletTitle == null && !SPEND.containsMatchIn(t)) return null

    var currency: String
    var raw: String
    val a = CUR_FIRST.find(t)
    if (a != null) {
      currency = a.groupValues[1]
      raw = a.groupValues[2]
    } else {
      val b = NUM_FIRST.find(t) ?: return null
      raw = b.groupValues[1]
      currency = b.groupValues[2]
    }
    currency = when (currency.uppercase().trimEnd('.')) {
      "RS", "₹" -> "INR"
      else -> currency.uppercase()
    }
    val amount = raw.replace(",", "").toDoubleOrNull() ?: return null
    if (amount <= 0 || amount > 10_000_000) return null

    val merchant = MERCHANT.find(t)?.groupValues?.get(1)?.trim()?.takeIf { it.length >= 2 && !it.equals("your", true) }
      ?: walletTitle?.trim()?.takeIf { it.isNotEmpty() && it.length <= 40 }
    return Payment(amount, currency, merchant?.let { tidy(it) })
  }

  /** "CARREFOUR MOE" → "Carrefour Moe"; keeps short all-caps words like "KFC". */
  private fun tidy(s: String): String =
    s.split(Regex("\\s+")).joinToString(" ") { w ->
      if (w.length <= 3 && w.all { it.isUpperCase() }) w else w.lowercase().replaceFirstChar { it.uppercase() }
    }
}
