package com.sanand.bypass.data.payments

import java.text.NumberFormat
import java.util.Currency
import java.util.Locale

/** "₹25.00" style money text for the earnings screen (iOS `moneyText`). */
fun moneyText(amount: Double, currency: String = "INR", locale: Locale = Locale.getDefault()): String {
    val code = currency.ifEmpty { "INR" }
    return runCatching {
        NumberFormat.getCurrencyInstance(locale).apply {
            this.currency = Currency.getInstance(code)
            minimumFractionDigits = 2
            maximumFractionDigits = 2
        }.format(amount)
    }.getOrElse { PaymentMath.formatMoney(amount, code) }
}
