package com.sanand.bypass.ui.mobility

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import com.sanand.bypass.data.mobility.Place
import com.sanand.bypass.data.mobility.Ride
import com.sanand.bypass.data.mobility.RideApi
import com.sanand.bypass.data.mobility.RideQuote
import com.sanand.bypass.data.mobility.RideRules
import com.sanand.bypass.ui.account.ErrorText
import com.sanand.bypass.ui.components.ByPassTopBar
import com.sanand.bypass.ui.components.PrimaryButton
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Radius
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalTime

/**
 * Offer a shared ride in two steps: where and when (then the portal works out the route and the price limit),
 * then seats and the price per seat. Changing the route or time asks for a new price.
 */
@Composable
fun OfferRideScreen(onClose: () -> Unit, onPublished: (Ride) -> Unit) {
    val scope = rememberCoroutineScope()
    var from by remember { mutableStateOf<Place?>(null) }
    var to by remember { mutableStateOf<Place?>(null) }
    var date by remember { mutableStateOf(LocalDate.now(RideRules.INDIA)) }
    var time by remember { mutableStateOf<LocalTime?>(null) }
    var quote by remember { mutableStateOf<RideQuote?>(null) }
    var seats by remember { mutableStateOf(1) }
    var price by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    BackHandler(enabled = !busy) { onClose() }
    val departAt = time?.let { RideRules.departAt(date, it) }
    fun resetQuote() {
        quote = null
        error = null
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding()) {
        ByPassTopBar("Offer a ride", onBack = { if (!busy) onClose() })
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding()
                .padding(horizontal = Spacing.l).padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.s),
        ) {
            FieldTitle("Route")
            PlaceField("From", from, "Where you start", onPick = { from = it; resetQuote() }, modifier = Modifier.testTag("offer-from"))
            PlaceField("To", to, "Where you're going", onPick = { to = it; resetQuote() }, near = from, modifier = Modifier.testTag("offer-to"))
            FieldTitle("Day", Modifier.padding(top = Spacing.m))
            DayChips(date, { date = it; resetQuote() })
            TimeField(time, { time = it; resetQuote() }, Modifier.padding(top = Spacing.xs))

            val q = quote
            if (q == null) {
                ErrorText(error, Modifier.padding(top = Spacing.s).testTag("offer-error"))
                PrimaryButton(
                    "Check route and price",
                    onClick = {
                        val problem = when {
                            from == null -> "Choose where you start."
                            to == null -> "Choose where you're going."
                            departAt == null -> "Choose a departure time."
                            else -> RideRules.departProblem(departAt)
                        }
                        if (problem != null) {
                            error = problem
                            return@PrimaryButton
                        }
                        busy = true
                        error = null
                        scope.launch {
                            try {
                                val result = RideApi.quote(from!!, to!!, departAt!!)
                                quote = result
                                seats = result.maxSeats.coerceAtLeast(1)
                                price = (result.suggestedPaise / 100).toString()
                            } catch (e: Exception) {
                                error = rideError(e)
                            } finally {
                                busy = false
                            }
                        }
                    },
                    busy = busy,
                    modifier = Modifier.padding(top = Spacing.m).testTag("offer-quote"),
                )
            } else {
                Column(
                    Modifier.padding(top = Spacing.m).fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.card)).padding(Spacing.l),
                    verticalArrangement = Arrangement.spacedBy(Spacing.s),
                ) {
                    Text("${"%.1f".format(q.routeKm)} km · about ${RideRules.durationLabel(q.routeMin)}", style = AppFont.semibold(16), color = Brand.ink, modifier = Modifier.testTag("offer-route"))
                    departAt?.let {
                        Text("Leaves ${RideRules.whenLabel(it)}, arrives about ${RideRules.timeLabel(q.etaAt ?: it)}", style = AppFont.regular(14), color = Brand.slate)
                    }
                    Text("You can ask up to ${RideRules.money(q.capPaise)} a seat on this route.", style = AppFont.regular(14), color = Brand.slate)
                }
                FieldTitle("Seats you're offering", Modifier.padding(top = Spacing.m))
                SeatStepper(seats, { seats = it }, min = 1, max = q.maxSeats.coerceAtLeast(1))
                FieldTitle("Price per seat", Modifier.padding(top = Spacing.m))
                MobilityField(
                    price, { v -> price = v.filter { it.isDigit() || it == '.' }.take(8) }, (q.suggestedPaise / 100).toString(),
                    prefix = "₹", keyboardType = KeyboardType.Decimal, modifier = Modifier.testTag("offer-price"),
                )
                Text(
                    "Suggested ${RideRules.money(q.suggestedPaise)}. Passengers pay you in cash or by UPI.",
                    style = AppFont.regular(13), color = Brand.muted, modifier = Modifier.padding(start = Spacing.xs),
                )
                FieldTitle("Note for passengers (optional)", Modifier.padding(top = Spacing.m))
                MobilityField(
                    notes, { if (it.length <= 300) notes = it }, "e.g. Small bags only",
                    capitalization = KeyboardCapitalization.Sentences, modifier = Modifier.testTag("offer-notes"),
                )
                ErrorText(error, Modifier.padding(top = Spacing.s).testTag("offer-error"))
                PrimaryButton(
                    "Publish ride",
                    onClick = {
                        val paise = RideRules.parseRupees(price)
                        val problem = RideRules.priceProblem(paise, q.capPaise) ?: departAt?.let { RideRules.departProblem(it) }
                        if (problem != null || departAt == null || paise == null) {
                            error = problem ?: "Choose a departure time."
                            return@PrimaryButton
                        }
                        busy = true
                        error = null
                        scope.launch {
                            try {
                                onPublished(RideApi.publish(q, departAt, seats, paise, notes))
                            } catch (e: Exception) {
                                val message = rideError(e)
                                // An expired quote needs a fresh price check.
                                if ((e as? com.sanand.bypass.data.api.PortalApiException)?.code == "quote_expired") quote = null
                                error = message
                            } finally {
                                busy = false
                            }
                        }
                    },
                    busy = busy,
                    modifier = Modifier.padding(top = Spacing.m).testTag("offer-publish"),
                )
            }
        }
    }
}
