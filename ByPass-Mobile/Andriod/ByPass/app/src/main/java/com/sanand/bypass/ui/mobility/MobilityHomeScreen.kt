package com.sanand.bypass.ui.mobility

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.automirrored.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.HourglassTop
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.ReportProblem
import androidx.compose.material.icons.outlined.Verified
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.sanand.bypass.ByPassApp
import com.sanand.bypass.BuildConfig
import com.sanand.bypass.core.AppConfig
import com.sanand.bypass.data.api.PortalApiException
import com.sanand.bypass.data.api.PortalApiFunctions
import com.sanand.bypass.data.mobility.AppMode
import com.sanand.bypass.data.mobility.ChatTarget
import com.sanand.bypass.data.mobility.ParcelRules
import com.sanand.bypass.data.mobility.Payment
import com.sanand.bypass.data.mobility.City
import com.sanand.bypass.data.mobility.IndianMobile
import com.sanand.bypass.data.mobility.MobilityAccount
import com.sanand.bypass.data.mobility.MobilityMe
import com.sanand.bypass.data.mobility.MobilityRole
import com.sanand.bypass.data.mobility.OnboardingRules
import com.sanand.bypass.data.mobility.Ride
import com.sanand.bypass.data.mobility.RideApi
import com.sanand.bypass.data.mobility.Availability
import com.sanand.bypass.data.mobility.QuickApi
import com.sanand.bypass.data.mobility.QuickOffer
import com.sanand.bypass.data.mobility.QuickRequest
import com.sanand.bypass.data.mobility.QuickRules
import com.sanand.bypass.push.MobilityPush
import com.sanand.bypass.ui.components.rememberLocationPermission
import com.sanand.bypass.ui.components.rememberNotificationPermission
import com.sanand.bypass.location.RidePinger
import androidx.compose.ui.platform.LocalContext
import com.sanand.bypass.ui.account.AccountSheet
import com.sanand.bypass.ui.account.ErrorText
import com.sanand.bypass.ui.account.FieldRow
import com.sanand.bypass.ui.account.GroupSection
import com.sanand.bypass.ui.account.IconRow
import com.sanand.bypass.ui.account.LabeledRow
import com.sanand.bypass.ui.account.ListRow
import com.sanand.bypass.ui.account.RowDivider
import com.sanand.bypass.ui.account.SectionButtonRow
import com.sanand.bypass.ui.account.initials
import com.sanand.bypass.ui.components.PrimaryButton
import com.sanand.bypass.ui.components.PullRefresh
import com.sanand.bypass.ui.components.SecondaryButton
import com.sanand.bypass.ui.components.StatusBadge
import com.sanand.bypass.ui.components.appear
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Radius
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.LocalTime

/** Where the home screen has navigated to (a small stack: Find a ride → a ride → back to the results). */
private sealed interface RideNav {
    data object Offer : RideNav
    data class PilotRide(val ride: Ride) : RideNav
    data object Find : RideNav
    data class PassengerRide(val ride: Ride) : RideNav
    data class QuickBook(val parcel: Boolean = false) : RideNav
    data class QuickTrip(val request: QuickRequest) : RideNav
    data class Incoming(val offer: QuickOffer) : RideNav
    data class PilotTrip(val request: QuickRequest) : RideNav
    data class Chat(val target: ChatTarget, val title: String) : RideNav
    data class Collect(val paymentId: Long) : RideNav
    data class Payments(val asPilot: Boolean) : RideNav
    data class Receipt(val paymentId: Long, val payment: Payment? = null) : RideNav
    data object Earnings : RideNav
}

/**
 * Passenger and Pilot home: quick rides (book, go online, incoming requests, the trip), shared rides (offer, find,
 * book, the trip), the account, the role status, pilot setup and the role switcher.
 */
@Composable
fun MobilityHomeScreen(me: MobilityMe, mode: AppMode) {
    val auth = ByPassApp.instance.auth
    val scope = rememberCoroutineScope()
    val uriHandler = LocalUriHandler.current
    val account = me.account
    var showSwitcher by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf(false) }
    var confirmSignOut by remember { mutableStateOf(false) }
    var pilotSetup by remember { mutableStateOf(false) }
    var cities by remember { mutableStateOf<List<City>>(emptyList()) }
    LaunchedEffect(Unit) { cities = runCatching { PortalApiFunctions.getMobilityCities() }.getOrDefault(emptyList()) }
    val cityName = cities.firstOrNull { it.id == account?.cityId }?.label

    if (pilotSetup && mode == AppMode.Pilot) {
        PilotSetupScreen(onClose = { pilotSetup = false })
        return
    }

    val context = LocalContext.current
    val approvedPilot = mode == AppMode.Pilot && me.role(MobilityRole.Pilot)?.isActive == true && me.pilot?.verification == "approved"
    val passenger = mode == AppMode.Passenger
    var stack by remember(mode) { mutableStateOf(listOf<RideNav>()) }
    val searchState = remember { RideSearchState() }
    var rides by remember(mode) { mutableStateOf<List<Ride>?>(null) }
    var ridesError by remember(mode) { mutableStateOf<String?>(null) }
    var reload by remember { mutableStateOf(0) }
    suspend fun loadRides() {
        if (!approvedPilot && !passenger) return
        try {
            val list = if (approvedPilot) RideApi.myRides() else RideApi.myBookings()
            rides = list
            ridesError = null
            if (approvedPilot) {
                // Keep sharing the position of a ride that's under way (e.g. after the app was closed); stop otherwise.
                val started = list.firstOrNull { it.status == "started" }
                if (started != null) RidePinger.start(context, started.id) else RidePinger.stopSharedRide(context)
            }
        } catch (e: Exception) {
            ridesError = rideError(e)
        }
    }
    LaunchedEffect(mode, approvedPilot, reload) { loadRides() }
    fun push(n: RideNav) { stack = stack + n }
    fun pop() { stack = stack.dropLast(1) }
    val changed: () -> Unit = { reload++ }

    // Quick rides ----------------------------------------------------------------------------------------
    val askLocation = rememberLocationPermission()
    val askNotifications = rememberNotificationPermission()
    var availability by remember(mode) { mutableStateOf<Availability?>(null) }
    var availabilityBusy by remember { mutableStateOf(false) }
    var availabilityError by remember { mutableStateOf<String?>(null) }
    var openQuick by remember(mode) { mutableStateOf<QuickRequest?>(null) }
    var resumed by remember(mode) { mutableStateOf(false) }
    LaunchedEffect(approvedPilot, passenger) { if (approvedPilot || passenger) MobilityPush.register() }
    suspend fun loadQuick() {
        try {
            if (passenger) {
                openQuick = QuickApi.active()?.takeIf { it.isRequester && it.isOpen }
                // Back into the trip after the app was closed.
                if (!resumed) openQuick?.let { push(RideNav.QuickTrip(it)) }
                resumed = true
            } else if (approvedPilot) {
                val a = QuickApi.currentAvailability()
                availability = a
                when (a.state) {
                    "online" -> RidePinger.online(context)
                    "on_trip" -> QuickApi.active()?.takeIf { it.isPilot }?.let { t ->
                        if (stack.none { it is RideNav.PilotTrip }) push(RideNav.PilotTrip(t))
                    }
                    else -> RidePinger.stopQuick(context)
                }
            }
        } catch (e: Exception) {
            availabilityError = rideError(e)
        }
    }
    LaunchedEffect(mode, approvedPilot, reload) { loadQuick() }
    fun setOnline(online: Boolean) {
        availabilityError = null
        val go: () -> Unit = {
            availabilityBusy = true
            scope.launch {
                try {
                    availability = QuickApi.availability(online = online, quickRide = if (online) true else null)
                    if (online) RidePinger.online(context) else RidePinger.stopQuick(context)
                } catch (e: Exception) {
                    availabilityError = rideError(e)
                } finally {
                    availabilityBusy = false
                }
            }
        }
        if (!online) return go()
        askNotifications()
        askLocation { granted -> if (granted) go() else availabilityError = "Allow location to go online: pilots are matched by where they are." }
    }
    fun setParcels(on: Boolean) {
        availabilityBusy = true
        availabilityError = null
        scope.launch {
            try {
                availability = QuickApi.availability(parcels = on)
            } catch (e: Exception) {
                availabilityError = rideError(e)
            } finally {
                availabilityBusy = false
            }
        }
    }
    val top0 = stack.lastOrNull()
    OfferWatcher(
        active = approvedPilot && availability?.state == "online" && top0 !is RideNav.Incoming && top0 !is RideNav.PilotTrip && top0 !is RideNav.Collect,
        onOffer = { push(RideNav.Incoming(it)) },
    )

    when (val top = stack.lastOrNull()) {
        RideNav.Offer -> {
            OfferRideScreen(onClose = ::pop, onPublished = { r -> reload++; stack = listOf(RideNav.PilotRide(r)) })
            return
        }
        is RideNav.PilotRide -> {
            PilotRideScreen(top.ride, onClose = ::pop, onChanged = changed, onChat = { push(RideNav.Chat(ChatTarget(quick = false, id = top.ride.id), "Ride chat")) })
            return
        }
        RideNav.Find -> {
            FindRideScreen(searchState, onClose = ::pop, onOpen = { push(RideNav.PassengerRide(it)) })
            return
        }
        is RideNav.PassengerRide -> {
            PassengerRideScreen(top.ride, searchState.seats, onClose = ::pop, onChanged = changed, onChat = { push(RideNav.Chat(ChatTarget(quick = false, id = top.ride.id), "Ride chat")) })
            return
        }
        is RideNav.QuickBook -> {
            QuickBookScreen(onClose = ::pop, onRequested = { r -> openQuick = r; stack = listOf(RideNav.QuickTrip(r)) }, parcel = top.parcel)
            return
        }
        is RideNav.QuickTrip -> {
            PassengerTripScreen(
                top.request,
                onClose = { stack = emptyList(); reload++ },
                onBookAgain = { stack = listOf(RideNav.QuickBook(parcel = top.request.isParcel)) },
                onChat = { r -> push(RideNav.Chat(ChatTarget(quick = true, id = r.id), r.pilotName?.substringBefore(' ') ?: "Your pilot")) },
                onReceipt = { push(RideNav.Receipt(it)) },
            )
            return
        }
        is RideNav.Incoming -> {
            IncomingRequestScreen(top.offer, onAccepted = { r -> stack = listOf(RideNav.PilotTrip(r)) }, onGone = ::pop)
            return
        }
        is RideNav.PilotTrip -> {
            PilotTripScreen(
                top.request,
                onClose = { stack = emptyList(); reload++ },
                onFinished = { reload++ },
                onChat = { r -> push(RideNav.Chat(ChatTarget(quick = true, id = r.id), r.passengerName?.substringBefore(' ') ?: "Chat")) },
                onCollect = { push(RideNav.Collect(it)) },
            )
            return
        }
        is RideNav.Chat -> {
            ChatScreen(top.target, top.title, onClose = ::pop)
            return
        }
        is RideNav.Collect -> {
            CollectScreen(top.paymentId, onClose = ::pop)
            return
        }
        is RideNav.Payments -> {
            PaymentsScreen(top.asPilot, onClose = ::pop, onOpen = { push(RideNav.Receipt(it.id, it)) })
            return
        }
        is RideNav.Receipt -> {
            ReceiptScreen(top.paymentId, top.payment, onClose = ::pop, onCollect = { push(RideNav.Collect(it.id)) })
            return
        }
        RideNav.Earnings -> {
            EarningsScreen(onClose = ::pop, onCollect = { push(RideNav.Collect(it.id)) }, onHistory = { push(RideNav.Payments(asPilot = true)) })
            return
        }
        null -> Unit
    }

    PullRefresh(
        onRefresh = {
            runCatching { auth.refreshMobility() }.onFailure { auth.handleAuthFailure(it) }
            loadRides()
        },
        modifier = Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding(),
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.xl),
        ) {
            // Header: greeting and the role chip that opens the switcher.
            Column(Modifier.padding(start = Spacing.l + Spacing.xs, end = Spacing.l, top = Spacing.l)) {
                RoleChip(mode, onClick = { showSwitcher = true })
                Text(
                    "${greeting()}, ${account?.name?.substringBefore(' ')?.takeIf { it.isNotBlank() } ?: "there"}",
                    style = AppFont.bold(30),
                    color = Brand.ink,
                    modifier = Modifier.padding(top = Spacing.m).appear().semantics { heading() },
                )
            }

            if (approvedPilot) {
                QuickRidePanel(availability, availabilityBusy, availabilityError, onOnline = ::setOnline, onParcels = ::setParcels)
            }
            if (passenger) {
                Column(Modifier.padding(horizontal = Spacing.l).appear(20), verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
                    openQuick?.let { q ->
                        ListRow(onClick = { push(RideNav.QuickTrip(q)) }, modifier = Modifier.clip(RoundedCornerShape(Radius.card)).background(Brand.surface).testTag("quick-open-trip")) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(if (q.isParcel) ParcelRules.senderStatus(q) else QuickRules.passengerStatus(q), style = AppFont.semibold(16), color = Brand.ink)
                                Text(if (q.isParcel) "Parcel to ${q.parcel?.receiverName ?: q.drop.name}" else "To ${q.drop.name}", style = AppFont.regular(13), color = Brand.muted)
                            }
                        }
                    }
                    if (openQuick == null) {
                        PrimaryButton("Where to?", { push(RideNav.QuickBook()) }, modifier = Modifier.testTag("quick-where-to"))
                        SecondaryButton("Send a parcel", { push(RideNav.QuickBook(parcel = true)) }, icon = Icons.Outlined.Inventory2, modifier = Modifier.testTag("quick-send-parcel"))
                    }
                }
            }
            when {
                approvedPilot -> RidesSection(
                    title = "Your rides",
                    action = "Offer a ride",
                    actionTag = "offer-ride",
                    onAction = { push(RideNav.Offer) },
                    intro = "Going somewhere? Offer the empty seats. Passengers going your way book and pay you directly.",
                    empty = "You haven't offered a ride yet.",
                    rides = rides,
                    error = ridesError,
                    forPassenger = false,
                    onOpen = { push(RideNav.PilotRide(it)) },
                )
                mode == AppMode.Pilot -> PilotStatusCard(me, onOpenSetup = { pilotSetup = true })
                else -> RidesSection(
                    title = "Your bookings",
                    action = "Find a ride",
                    actionTag = "find-ride",
                    onAction = { push(RideNav.Find) },
                    intro = "Share a ride with a pilot going your way${cityName?.let { " in $it" } ?: ""}. Pay in cash or by UPI.",
                    empty = "No bookings yet.",
                    rides = rides,
                    error = ridesError,
                    forPassenger = true,
                    onOpen = { push(RideNav.PassengerRide(it)) },
                )
            }
            if (approvedPilot) {
                TextButton(onClick = { pilotSetup = true }, modifier = Modifier.padding(horizontal = Spacing.l).testTag("pilot-open-setup")) {
                    Text("View pilot application", style = AppFont.semibold(15), color = Brand.primary)
                }
            }

            if (approvedPilot || passenger) {
                GroupSection("Money", modifier = Modifier.appear(40)) {
                    if (approvedPilot) {
                        IconRow(Icons.Outlined.AccountBalanceWallet, "Earnings", { push(RideNav.Earnings) }, Modifier.testTag("mobility-earnings"))
                    }
                    if (approvedPilot && passenger) RowDivider()
                    if (passenger) {
                        IconRow(Icons.AutoMirrored.Outlined.ReceiptLong, "Payments and receipts", { push(RideNav.Payments(asPilot = false)) }, Modifier.testTag("mobility-payments"))
                    }
                }
            }

            if (account != null) {
                GroupSection("Profile", modifier = Modifier.appear(60)) {
                    ListRow(onClick = { editing = true }, modifier = Modifier.testTag("mobility-profile")) {
                        Box(Modifier.size(52.dp).background(Brand.primary, CircleShape), contentAlignment = Alignment.Center) {
                            Text(initials(account.name), style = AppFont.bold(18), color = Brand.onPrimary)
                        }
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(account.name, style = AppFont.semibold(17), color = Brand.ink)
                            Text(account.email ?: "", style = AppFont.regular(13), color = Brand.muted)
                        }
                    }
                    RowDivider()
                    FieldRow("Mobile", IndianMobile.format(account.mobile))
                    RowDivider()
                    FieldRow("City", cityName)
                    RowDivider()
                    FieldRow(
                        "Emergency contact",
                        account.emergencyName?.let { n -> listOfNotNull(n, IndianMobile.format(account.emergencyPhone)).joinToString(" · ") },
                    )
                    RowDivider()
                    IconRow(Icons.Outlined.Edit, "Edit profile", { editing = true }, Modifier.testTag("mobility-edit-profile"))
                }
            }

            GroupSection("Roles", footer = "One account for every role. Switch any time.", modifier = Modifier.appear(100)) {
                me.modes.forEachIndexed { i, m ->
                    if (i > 0) RowDivider()
                    LabeledRow(m.title) {
                        val status = roleStatusText(me, m)
                        if (m == mode) StatusBadge("Current", Brand.success)
                        else if (status != null) StatusBadge(status, Brand.warning)
                    }
                }
                RowDivider()
                IconRow(Icons.Filled.KeyboardArrowDown, if (me.addableRoles.isEmpty()) "Switch role" else "Switch or add a role", { showSwitcher = true }, Modifier.testTag("mobility-switch-role"))
            }

            GroupSection(modifier = Modifier.appear(140)) {
                IconRow(Icons.Outlined.Info, "Privacy policy", { runCatching { uriHandler.openUri(AppConfig.privacyUrl) } }, chevron = false)
                RowDivider()
                IconRow(Icons.Outlined.Info, "Terms of service", { runCatching { uriHandler.openUri(AppConfig.termsUrl) } }, chevron = false)
                RowDivider()
                LabeledRow("Version") { Text(BuildConfig.VERSION_NAME, style = AppFont.regular(15), color = Brand.muted) }
            }

            GroupSection(modifier = Modifier.appear(180)) {
                SectionButtonRow("Sign out", onClick = { confirmSignOut = true }, color = Brand.danger, modifier = Modifier.testTag("mobility-sign-out"))
            }
        }
    }

    if (showSwitcher) RoleSwitcherSheet(me, mode, onDismiss = { showSwitcher = false })

    if (editing && account != null) {
        EditProfileSheet(account, cities, onDismiss = { editing = false })
    }

    if (confirmSignOut) {
        AlertDialog(
            onDismissRequest = { confirmSignOut = false },
            title = { Text("Sign out?", style = AppFont.semibold(17)) },
            text = { Text("You can sign in again with the same Google account.", style = AppFont.regular(14)) },
            confirmButton = {
                TextButton(onClick = { confirmSignOut = false; scope.launch { auth.signOut() } }, modifier = Modifier.testTag("mobility-sign-out-confirm")) {
                    Text("Sign out", style = AppFont.semibold(15), color = Brand.danger)
                }
            },
            dismissButton = { TextButton(onClick = { confirmSignOut = false }) { Text("Cancel", style = AppFont.semibold(15), color = Brand.ink) } },
            containerColor = Brand.surface,
        )
    }
}

/** "Offer a ride" / "Find a ride", then the live rides first and the rest after. */
@Composable
private fun RidesSection(
    title: String,
    action: String,
    actionTag: String,
    onAction: () -> Unit,
    intro: String,
    empty: String,
    rides: List<Ride>?,
    error: String?,
    forPassenger: Boolean,
    onOpen: (Ride) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
        Column(Modifier.padding(horizontal = Spacing.l).appear(30), verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
            Text(intro, style = AppFont.regular(15), color = Brand.slate)
            PrimaryButton(action, onAction, modifier = Modifier.testTag(actionTag))
        }
        Text(title, style = AppFont.semibold(17), color = Brand.ink, modifier = Modifier.padding(horizontal = Spacing.l + Spacing.xs).padding(top = Spacing.s))
        when {
            error != null && rides == null -> ErrorText(error, Modifier.padding(horizontal = Spacing.l))
            rides == null -> Text("Loading…", style = AppFont.regular(14), color = Brand.muted, modifier = Modifier.padding(horizontal = Spacing.l + Spacing.xs))
            rides.isEmpty() -> Text(empty, style = AppFont.regular(14), color = Brand.muted, modifier = Modifier.padding(horizontal = Spacing.l + Spacing.xs).testTag("rides-empty"))
            else -> rides.forEachIndexed { i, r ->
                RideCard(r, onClick = { onOpen(r) }, forPassenger = forPassenger, modifier = Modifier.testTag("my-ride-$i"))
            }
        }
    }
}

private fun greeting(): String = when (LocalTime.now().hour) {
    in 5..11 -> "Good morning"
    in 12..16 -> "Good afternoon"
    else -> "Good evening"
}

/** "Passenger ▾": shows the current role and opens the switcher. */
@Composable
private fun RoleChip(mode: AppMode, onClick: () -> Unit) {
    Row(
        Modifier
            .clip(RoundedCornerShape(Radius.pill))
            .background(Brand.surface)
            .border(1.dp, Brand.border, RoundedCornerShape(Radius.pill))
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = Spacing.m, vertical = Spacing.s)
            .testTag("role-chip"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        Icon(mode.icon, null, tint = Brand.primary, modifier = Modifier.size(18.dp))
        Text(mode.title, style = AppFont.semibold(14), color = Brand.ink)
        Icon(Icons.Filled.KeyboardArrowDown, "Switch role", tint = Brand.muted, modifier = Modifier.size(18.dp))
    }
}

@Composable
internal fun InfoCard(icon: ImageVector, tint: Color, title: String, body: String, tag: String, inset: Boolean = true) {
    Row(
        Modifier
            .padding(horizontal = if (inset) Spacing.l else 0.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(Radius.card))
            .background(Brand.surface)
            .padding(Spacing.l)
            .appear(30)
            .testTag(tag),
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Box(Modifier.size(40.dp).clip(CircleShape).background(tint.copy(alpha = 0.14f)), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = tint, modifier = Modifier.size(22.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
            Text(title, style = AppFont.semibold(16), color = Brand.ink)
            Text(body, style = AppFont.regular(14), color = Brand.slate)
        }
    }
}

/** Where the pilot is in verification, with the way into pilot setup. */
@Composable
private fun PilotStatusCard(me: MobilityMe, onOpenSetup: () -> Unit) {
    val role = me.role(MobilityRole.Pilot)
    val pilot = me.pilot
    val verification = pilot?.verification
    Column(verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
        when {
            role?.isActive == true && verification == "approved" -> InfoCard(
                Icons.Outlined.Verified, Brand.success, "You're an approved pilot",
                "Offering rides and taking requests opens in the next update.", "pilot-approved",
            )
            verification == "submitted" -> InfoCard(
                Icons.Outlined.HourglassTop, Brand.info, "Documents under review",
                "ByPass is checking your licence, vehicle and documents. We'll let you know when you're approved.", "pilot-submitted",
            )
            verification == "rejected" -> InfoCard(
                Icons.Outlined.ReportProblem, Brand.danger, "Changes needed",
                pilot.rejectionReason ?: "Some details or documents need to be fixed before you can drive.", "pilot-rejected",
            )
            else -> InfoCard(
                Icons.Outlined.HourglassTop, Brand.warning, "Finish your pilot setup",
                "Add your driving licence, vehicle, RC, insurance and a photo. Our team checks them, usually within a day.",
                "pilot-draft",
            )
        }
        val action = when (verification) {
            "submitted", "approved" -> "View application"
            "rejected" -> "Fix and send again"
            else -> "Continue setup"
        }
        if (verification == "submitted" || verification == "approved") {
            TextButton(onClick = onOpenSetup, modifier = Modifier.padding(horizontal = Spacing.l).testTag("pilot-open-setup")) {
                Text(action, style = AppFont.semibold(15), color = Brand.primary)
            }
        } else {
            PrimaryButton(action, onOpenSetup, modifier = Modifier.padding(horizontal = Spacing.l).testTag("pilot-open-setup"))
        }
    }
}

/** Edit name, mobile, city and emergency contact. Sends only what changed. */
@Composable
private fun EditProfileSheet(account: MobilityAccount, cities: List<City>, onDismiss: () -> Unit) {
    val auth = ByPassApp.instance.auth
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf(account.name) }
    var mobile by remember { mutableStateOf(account.mobile?.removePrefix("+91").orEmpty()) }
    var cityId by remember { mutableStateOf(account.cityId) }
    var emergencyName by remember { mutableStateOf(account.emergencyName.orEmpty()) }
    var emergencyPhone by remember { mutableStateOf(account.emergencyPhone?.removePrefix("+91").orEmpty()) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    AccountSheet(onDismiss = onDismiss) { close ->
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = Spacing.xl).padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.s),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Edit profile", style = AppFont.bold(22), color = Brand.ink, modifier = Modifier.weight(1f).semantics { heading() })
                TextButton(onClick = close, enabled = !saving) { Text("Cancel", style = AppFont.semibold(15), color = Brand.muted) }
            }
            FieldTitle("Full name")
            MobilityField(name, { if (it.length <= OnboardingRules.NAME_MAX) name = it }, "Your name", modifier = Modifier.testTag("edit-name"))
            FieldTitle("Mobile number", Modifier.padding(top = Spacing.s))
            MobilityField(mobile, { v -> mobile = v.filter { it.isDigit() || it == ' ' }.take(12) }, "98765 43210", prefix = "+91", keyboardType = KeyboardType.Phone, modifier = Modifier.testTag("edit-mobile"))
            if (cities.size > 1) {
                FieldTitle("City", Modifier.padding(top = Spacing.s))
                cities.forEach { c ->
                    ChoiceCard(c.name, c.state, selected = c.id == cityId, onClick = { cityId = c.id }, modifier = Modifier.testTag("edit-city-${c.id}"))
                }
            }
            FieldTitle("Emergency contact name", Modifier.padding(top = Spacing.s))
            MobilityField(emergencyName, { if (it.length <= 120) emergencyName = it }, "e.g. Priya Shah", modifier = Modifier.testTag("edit-emergency-name"))
            FieldTitle("Emergency contact number", Modifier.padding(top = Spacing.s))
            MobilityField(emergencyPhone, { v -> emergencyPhone = v.filter { it.isDigit() || it == ' ' }.take(12) }, "98765 43210", prefix = "+91", keyboardType = KeyboardType.Phone, modifier = Modifier.testTag("edit-emergency-phone"))
            ErrorText(error, Modifier.padding(top = Spacing.s).testTag("edit-error"))
            PrimaryButton(
                "Save",
                onClick = {
                    val problem = OnboardingRules.about(name, mobile, cityId)
                        ?: OnboardingRules.emergency(mobile, emergencyName, emergencyPhone)
                        ?: if (account.emergencyPhone != null && emergencyPhone.isBlank()) "An emergency contact can be changed but not removed." else null
                    if (problem != null) {
                        error = problem
                        return@PrimaryButton
                    }
                    val newMobile = IndianMobile.normalize(mobile)
                    val newEmergency = emergencyPhone.takeIf { it.isNotBlank() }?.let { IndianMobile.normalize(it) }
                    val changes = ProfileChanges(
                        name = name.trim().takeIf { it != account.name },
                        mobile = newMobile?.takeIf { it != account.mobile },
                        cityId = cityId?.takeIf { it != account.cityId },
                        emergencyName = emergencyName.trim().takeIf { it.isNotEmpty() && it != account.emergencyName },
                        emergencyPhone = newEmergency?.takeIf { it != account.emergencyPhone },
                    )
                    if (changes.isEmpty) {
                        close()
                        return@PrimaryButton
                    }
                    saving = true
                    error = null
                    scope.launch {
                        try {
                            auth.updateProfile(changes.name, changes.mobile, changes.cityId, changes.emergencyName, changes.emergencyPhone)
                            close()
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            if (!auth.handleAuthFailure(e)) {
                                error = (e as? PortalApiException)?.message ?: "We couldn't save your changes. Please try again."
                            }
                        } finally {
                            saving = false
                        }
                    }
                },
                busy = saving,
                modifier = Modifier.padding(top = Spacing.m).testTag("edit-save"),
            )
        }
    }
}

private data class ProfileChanges(
    val name: String?,
    val mobile: String?,
    val cityId: Long?,
    val emergencyName: String?,
    val emergencyPhone: String?,
) {
    val isEmpty: Boolean get() = listOf(name, mobile, cityId, emergencyName, emergencyPhone).all { it == null }
}
