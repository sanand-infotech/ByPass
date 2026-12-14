package com.urbroute.captain.ui.support

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.GppMaybe
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.TripRepository
import com.urbroute.captain.data.model.Trip
import com.urbroute.captain.data.payments.PaymentDates
import com.urbroute.captain.data.support.PassengerIncident
import com.urbroute.captain.data.support.PaymentIssue
import com.urbroute.captain.data.support.SupportCategory
import com.urbroute.captain.data.support.SupportError
import com.urbroute.captain.data.support.SupportTicket
import com.urbroute.captain.data.support.SupportTicketDraft
import com.urbroute.captain.ui.components.Card
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.components.pressable
import com.urbroute.captain.ui.earnings.tripTitle
import com.urbroute.captain.ui.state.LocalSettlements
import com.urbroute.captain.ui.state.LocalTripEarnings
import com.urbroute.captain.ui.state.LocalTrips
import com.urbroute.captain.ui.state.LocalUser
import com.urbroute.captain.ui.state.SupportViewModel
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.LocalDate

/**
 * Raise a support ticket: pick a category, then fill in the form for it. Payment issues and passenger reports
 * have their own fields; trips and passengers come from dropdowns that narrow each other.
 * After sending, the sheet closes and [onCreated] opens the new ticket. Port of iOS `NewTicketView`.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NewTicketSheet(
    support: SupportViewModel,
    onDismiss: () -> Unit,
    onCreated: (SupportTicket) -> Unit,
    preselectedCategory: SupportCategory? = null,
    /** Raised from a trip's screen: that trip is already chosen and attached to the ticket. */
    preselectedTripId: Long? = null,
) {
    val user = LocalUser.current
    val today = LocalTrips.current
    val earnings = LocalTripEarnings.current
    val settlements = LocalSettlements.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = { true })
    val scope = rememberCoroutineScope()

    var category by remember { mutableStateOf(preselectedCategory) }
    var trips by remember { mutableStateOf<List<Trip>>(emptyList()) }
    var tripsLoaded by remember { mutableStateOf(false) }

    var tripId by remember { mutableStateOf(preselectedTripId) }
    var passengerKey by remember { mutableStateOf<String?>(null) }
    var paymentIssue by remember { mutableStateOf(PaymentIssue.MissingPayment) }
    var incident by remember { mutableStateOf(PassengerIncident.NoShow) }
    var subject by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var expectedAmount by remember { mutableStateOf("") }
    var receivedAmount by remember { mutableStateOf("") }
    var reference by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }

    val close: () -> Unit = { scope.launch { sheetState.hide() }.invokeOnCompletion { onDismiss() } }

    LaunchedEffect(Unit) {
        val history = try {
            TripRepository(user).history()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            emptyList()
        }
        val all = history + today.trips.filter { t -> history.none { it.id == t.id } }
        fun day(trip: Trip): LocalDate = PaymentDates.parseDate(trip.tripDate ?: trip.appointmentDate) ?: LocalDate.MIN
        trips = all.sortedByDescending(::day)
        // A passenger report needs the passenger too; take it from the trip this ticket was opened for.
        preselectedTripId?.let { id ->
            trips.firstOrNull { it.id == id }?.let { passengerKey = passengerKeyOf(it) }
        }
        tripsLoaded = true
    }

    // Passengers from the loaded trips, one per person, by name.
    val passengers = remember(trips) {
        trips.map { passengerKeyOf(it) to it.passengerName }.distinctBy { it.first }.sortedBy { it.second }
    }
    /** Trips for the picker; narrowed to the chosen passenger on a passenger report. */
    val tripChoices = if (category == SupportCategory.Passenger && passengerKey != null) {
        trips.filter { passengerKeyOf(it) == passengerKey }
    } else {
        trips
    }

    /** Payment form: fill the amount and transaction ID the app already knows for the chosen trip. */
    fun prefillPayment() {
        if (category != SupportCategory.Payment) return
        val trip = trips.firstOrNull { it.id == tripId } ?: return
        val status = settlements?.settlement(trip, earnings) ?: return
        if (expectedAmount.isEmpty()) status.amount?.let { expectedAmount = String.format(java.util.Locale.US, "%.2f", it) }
        if (paymentIssue.asksForReference && reference.isEmpty()) status.reference?.let { reference = it }
    }

    fun selectTrip(id: Long?) {
        tripId = id
        trips.firstOrNull { it.id == id }?.let { passengerKey = passengerKeyOf(it) }
        prefillPayment()
    }

    fun selectPassenger(key: String?) {
        passengerKey = key
        // A passenger narrows the trips; keep the trip only if it was theirs.
        if (key != null) {
            val current = trips.firstOrNull { it.id == tripId }
            if (current != null && passengerKeyOf(current) != key) tripId = null
            val theirs = trips.filter { passengerKeyOf(it) == key }
            if (tripId == null && theirs.size == 1) tripId = theirs.first().id
        }
    }

    fun subjectPlaceholder(category: SupportCategory): String = when (category) {
        SupportCategory.Payment -> paymentIssue.title
        SupportCategory.Passenger -> "Passenger report: ${incident.title}"
        else -> "A short summary"
    }

    fun problem(category: SupportCategory): String? {
        if (message.trim().length < 5) return "Write a few words about the problem."
        if (!(category == SupportCategory.Payment || category == SupportCategory.Passenger) && subject.isBlank()) return "Add a subject."
        if (category.requiresTrip && tripId == null) return "Choose the trip."
        if (category == SupportCategory.Passenger && passengerKey == null) return "Choose the passenger."
        for (amount in listOf(expectedAmount, receivedAmount)) {
            if (amount.isNotEmpty() && amount.toDoubleOrNull() == null) return "Amounts must be numbers."
        }
        return null
    }

    fun send(category: SupportCategory) {
        if (problem(category) != null) return
        scope.launch {
            sending = true
            errorText = null
            val trip = trips.firstOrNull { it.id == tripId }
            val details = mutableMapOf<String, String>()
            trip?.let { details["trip_label"] = tripLabelWithPassenger(it) }
            when (category) {
                SupportCategory.Payment -> {
                    details["issue"] = paymentIssue.raw
                    if (paymentIssue.asksForAmounts) {
                        if (expectedAmount.isNotEmpty()) details["expected_amount"] = expectedAmount
                        if (receivedAmount.isNotEmpty()) details["received_amount"] = receivedAmount
                    }
                    val ref = reference.trim()
                    if (paymentIssue.asksForReference && ref.isNotEmpty()) details["payment_reference"] = ref
                }
                SupportCategory.Passenger -> {
                    details["incident"] = incident.raw
                    passengers.firstOrNull { it.first == passengerKey }?.let { details["passenger_name"] = it.second }
                }
                else -> Unit
            }
            val typed = subject.trim()
            val draft = SupportTicketDraft(
                category = category,
                subject = typed.ifEmpty { subjectPlaceholder(category) }.take(120),
                description = message.trim().take(2000),
                // Fall back to the chosen id: a trip outside the loaded history window is still this ticket's trip.
                tripId = trip?.id ?: tripId,
                passengerId = if (category == SupportCategory.Passenger) trip?.passengers?.id else null,
                details = details,
            )
            try {
                val ticket = support.create(draft)
                sheetState.hide()
                onDismiss()
                onCreated(ticket)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                errorText = (e as? SupportError)?.message ?: "Could not send your ticket. Check your connection and try again."
            } finally {
                sending = false
            }
        }
    }

    ModalBottomSheet(
        onDismissRequest = { if (!sending) onDismiss() },
        sheetState = sheetState,
        containerColor = Brand.canvas,
        dragHandle = null,
    ) {
        Column(Modifier.fillMaxSize().padding(top = Spacing.s).imePadding()) {
            CenterAlignedTopAppBar(
                title = { Text(category?.title ?: "New ticket", style = AppFont.semibold(17), color = Brand.ink) },
                navigationIcon = {
                    if (category != null && preselectedCategory == null) {
                        TextButton(onClick = { category = null; errorText = null }, modifier = Modifier.testTag("ticket-categories")) {
                            Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, null, Modifier.size(20.dp), tint = Brand.info)
                            Text("Categories", style = AppFont.regular(16), color = Brand.info)
                        }
                    } else {
                        TextButton(onClick = close, modifier = Modifier.testTag("sheet-close")) {
                            Text("Cancel", style = AppFont.regular(16), color = Brand.info)
                        }
                    }
                },
                windowInsets = WindowInsets(0),
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Brand.canvas),
            )
            AnimatedContent(category, transitionSpec = { fadeIn() togetherWith fadeOut() }, label = "ticket-step", modifier = Modifier.weight(1f)) { current ->
                if (current == null) {
                    CategoryPicker { category = it }
                } else {
                    Column(Modifier.fillMaxSize()) {
                        Column(
                            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(Spacing.l),
                            verticalArrangement = Arrangement.spacedBy(Spacing.l),
                        ) {
                            val tripPicker: @Composable (Boolean) -> Unit = { required ->
                                TripPicker(
                                    required = required,
                                    loaded = tripsLoaded,
                                    choices = tripChoices,
                                    selectedId = tripId,
                                    onSelect = ::selectTrip,
                                )
                            }
                            when (current) {
                                SupportCategory.Payment -> {
                                    FormBox("Issue", padding = 0.dp) {
                                        DropdownField(
                                            selectedText = paymentIssue.title,
                                            options = PaymentIssue.entries,
                                            optionText = { it.title },
                                            onSelect = { paymentIssue = it; prefillPayment() },
                                            tag = "payment-issue",
                                            optionTag = { "payment-issue-${it.raw}" },
                                        )
                                    }
                                    tripPicker(false)
                                    if (paymentIssue.asksForAmounts) {
                                        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
                                            FormBox("Expected ($)", Modifier.weight(1f)) {
                                                InputText(expectedAmount, { expectedAmount = it }, "0.00", "payment-expected", keyboard = KeyboardType.Decimal)
                                            }
                                            FormBox("Received ($)", Modifier.weight(1f)) {
                                                InputText(receivedAmount, { receivedAmount = it }, "0.00", "payment-received", keyboard = KeyboardType.Decimal)
                                            }
                                        }
                                    }
                                    if (paymentIssue.asksForReference) {
                                        FormBox("Transaction ID (if you have it)") {
                                            InputText(
                                                reference, { reference = it }, "e.g. ACH-20261206-48812", "payment-reference-field",
                                                capitalization = KeyboardCapitalization.Characters,
                                            )
                                        }
                                    }
                                }
                                SupportCategory.Passenger -> {
                                    tripPicker(true)
                                    FormBox("Passenger", padding = 0.dp) {
                                        DropdownField(
                                            selectedText = passengers.firstOrNull { it.first == passengerKey }?.second ?: "Choose a passenger",
                                            options = listOf<Pair<String, String>?>(null) + passengers,
                                            optionText = { it?.second ?: "Choose a passenger" },
                                            onSelect = { selectPassenger(it?.first) },
                                            tag = "passenger-picker",
                                            placeholder = passengerKey == null,
                                        )
                                    }
                                    FormBox("Incident", padding = 0.dp) {
                                        DropdownField(
                                            selectedText = incident.title,
                                            options = PassengerIncident.entries,
                                            optionText = { it.title },
                                            onSelect = { incident = it },
                                            tag = "passenger-incident",
                                            optionTag = { "passenger-incident-${it.raw}" },
                                        )
                                    }
                                    if (incident == PassengerIncident.Safety) {
                                        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s), verticalAlignment = Alignment.CenterVertically) {
                                            Icon(Icons.Filled.GppMaybe, null, Modifier.size(18.dp), tint = Brand.danger)
                                            Text("In an emergency, call 911 first.", style = AppFont.semibold(13), color = Brand.danger)
                                        }
                                    }
                                }
                                SupportCategory.Trip -> tripPicker(false)
                                else -> Unit
                            }

                            val optionalSubject = current == SupportCategory.Payment || current == SupportCategory.Passenger
                            FormBox(if (optionalSubject) "Subject (optional)" else "Subject") {
                                InputText(subject, { subject = it }, subjectPlaceholder(current), "ticket-subject")
                            }
                            FormBox(if (current == SupportCategory.Passenger) "What happened" else "Message") {
                                InputText(
                                    message, { message = it }, messagePlaceholder(current), "ticket-message",
                                    singleLine = false, minLines = 4, maxLines = 8,
                                )
                            }

                            errorText?.let {
                                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s), verticalAlignment = Alignment.CenterVertically) {
                                    Icon(Icons.Filled.Warning, null, Modifier.size(16.dp), tint = Brand.danger)
                                    Text(it, style = AppFont.regular(13), color = Brand.danger)
                                }
                            }
                            Text(followUpText(current), style = AppFont.regular(12), color = Brand.muted)
                        }
                        val ready = problem(current) == null
                        Box(Modifier.fillMaxWidth().background(Brand.surface).navigationBarsPadding().padding(horizontal = Spacing.l, vertical = Spacing.m)) {
                            PrimaryButton(
                                "Send ticket",
                                onClick = { send(current) },
                                enabled = ready,
                                busy = sending,
                                modifier = Modifier.testTag("ticket-submit"),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CategoryPicker(onPick: (SupportCategory) -> Unit) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(Spacing.l).navigationBarsPadding(),
        verticalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        Text("What do you need help with?", style = AppFont.semibold(15), color = Brand.ink, modifier = Modifier.padding(bottom = Spacing.xs))
        SupportCategory.entries.forEach { item ->
            Card(
                Modifier
                    .fillMaxWidth()
                    .pressable({ onPick(item) })
                    .testTag("support-category-${item.raw}"),
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.m), verticalAlignment = Alignment.CenterVertically) {
                    IconTile(item.icon, highlighted = item == SupportCategory.Payment, size = 40.dp)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(item.title, style = AppFont.semibold(15), color = Brand.ink)
                        Text(item.subtitle, style = AppFont.regular(12), color = Brand.muted)
                    }
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, Modifier.size(18.dp), tint = Brand.muted)
                }
            }
        }
    }
}

@Composable
private fun TripPicker(required: Boolean, loaded: Boolean, choices: List<Trip>, selectedId: Long?, onSelect: (Long?) -> Unit) {
    val title = if (required) "Trip" else "Trip (optional)"
    when {
        !loaded -> FormBox(title) {
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s), verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(Modifier.size(16.dp), color = Brand.muted, strokeWidth = 2.dp)
                Text("Loading your trips…", style = AppFont.regular(15), color = Brand.muted)
            }
        }
        choices.isEmpty() -> FormBox(title) {
            Text("No recent trips found.", style = AppFont.regular(15), color = Brand.muted)
        }
        else -> FormBox(title, padding = 0.dp) {
            val none = if (required) "Choose a trip" else "Not about one trip"
            DropdownField(
                selectedText = choices.firstOrNull { it.id == selectedId }?.let(::tripLabelWithPassenger) ?: none,
                options = listOf<Trip?>(null) + choices,
                optionText = { it?.let(::tripLabelWithPassenger) ?: none },
                onSelect = { onSelect(it?.id) },
                tag = "trip-picker",
                placeholder = selectedId == null,
            )
        }
    }
}

/** Single- or multi-line text input inside a [FormBox]. */
@Composable
private fun InputText(
    value: String,
    onChange: (String) -> Unit,
    placeholder: String,
    tag: String,
    keyboard: KeyboardType = KeyboardType.Text,
    capitalization: KeyboardCapitalization = KeyboardCapitalization.Sentences,
    singleLine: Boolean = true,
    minLines: Int = 1,
    maxLines: Int = 1,
    style: TextStyle = AppFont.regular(15),
) {
    Box(Modifier.fillMaxWidth()) {
        if (value.isEmpty()) Text(placeholder, style = style, color = Brand.muted)
        BasicTextField(
            value = value,
            onValueChange = onChange,
            textStyle = style.copy(color = Brand.ink),
            cursorBrush = SolidColor(Brand.yellow),
            singleLine = singleLine,
            minLines = minLines,
            maxLines = if (singleLine) 1 else maxLines,
            keyboardOptions = KeyboardOptions(capitalization = capitalization, keyboardType = keyboard),
            modifier = Modifier.fillMaxWidth().testTag(tag),
        )
    }
}

/** Same key as iOS: the passenger id when known, otherwise the name. */
private fun passengerKeyOf(trip: Trip): String = trip.passengers?.id?.let { "p$it" } ?: "n${trip.passengerName}"

/** "Trip UR-1031 · Sat, Nov 28 · Marcus Lee" (iOS `NewTicketView.label`). */
internal fun tripLabelWithPassenger(trip: Trip): String = "${tripTitle(trip)} · ${trip.passengerName}"

private fun messagePlaceholder(category: SupportCategory): String = when (category) {
    SupportCategory.Payment -> "Tell the office what you expected and what happened."
    SupportCategory.Passenger -> "Describe what happened, when and where."
    else -> "Describe the problem."
}

private fun followUpText(category: SupportCategory): String = when (category) {
    SupportCategory.Payment ->
        "The office checks your trips and settlements and replies here. You'll see the status change in Support."
    SupportCategory.Passenger ->
        "Your report goes to the office with the trip and passenger. They follow up with you here."
    else -> "The office replies here. You'll see the status change in Support."
}
