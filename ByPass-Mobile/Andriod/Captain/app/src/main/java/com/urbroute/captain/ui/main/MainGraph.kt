package com.urbroute.captain.ui.main

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ListAlt
import androidx.compose.material.icons.filled.AccountCircle
import androidx.compose.material.icons.filled.FrontHand
import androidx.compose.material.icons.filled.Map
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.urbroute.captain.core.DebugFlags
import com.urbroute.captain.data.DriverDocumentKind
import com.urbroute.captain.data.DriverStatusService
import com.urbroute.captain.data.OpenTripsBackend
import com.urbroute.captain.data.ShiftBackend
import com.urbroute.captain.data.TripEarningsRepository
import com.urbroute.captain.data.TripRepository
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.ui.account.AccountScreen
import com.urbroute.captain.ui.account.ChangePasswordScreen
import com.urbroute.captain.ui.account.DocumentCaptureScreen
import com.urbroute.captain.ui.account.DocumentsScreen
import com.urbroute.captain.ui.account.MyDocumentsScreen
import com.urbroute.captain.ui.account.HistoryScreen
import com.urbroute.captain.ui.account.ProfileScreen
import com.urbroute.captain.ui.account.SignatureSetupScreen
import com.urbroute.captain.ui.account.VehicleDocumentsScreen
import com.urbroute.captain.ui.home.HomeScreen
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.nav.Navigator
import com.urbroute.captain.ui.nav.Routes
import com.urbroute.captain.ui.nav.Tab
import com.urbroute.captain.ui.opentrips.OpenTripsScreen
import com.urbroute.captain.ui.run.TripRunScreen
import com.urbroute.captain.ui.shift.ShiftHistoryScreen
import com.urbroute.captain.ui.state.DrivingController
import com.urbroute.captain.ui.state.LocalDriving
import com.urbroute.captain.ui.state.LocalOpenTrips
import com.urbroute.captain.ui.state.LocalShift
import com.urbroute.captain.ui.state.LocalTripEarnings
import com.urbroute.captain.ui.state.LocalSettlements
import com.urbroute.captain.ui.state.SettlementViewModel
import com.urbroute.captain.ui.state.LocalSupport
import com.urbroute.captain.ui.state.SupportViewModel
import com.urbroute.captain.data.support.SupportBackend
import com.urbroute.captain.ui.support.SupportScreen
import com.urbroute.captain.ui.support.TicketDetailScreen
import com.urbroute.captain.data.payments.SettlementBackend
import com.urbroute.captain.data.payments.SettlementSchedule
import com.urbroute.captain.ui.earnings.EarningsScreen
import com.urbroute.captain.ui.earnings.SettlementInfoScreen
import com.urbroute.captain.ui.earnings.TripEarningsDetailScreen
import com.urbroute.captain.ui.state.LocalTrips
import com.urbroute.captain.ui.state.LocalUser
import com.urbroute.captain.ui.state.OpenTripsViewModel
import com.urbroute.captain.ui.state.ShiftViewModel
import com.urbroute.captain.ui.state.TripEarningsViewModel
import com.urbroute.captain.ui.state.TripsViewModel
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.trips.TripDetailScreen
import com.urbroute.captain.ui.trips.TripsScreen
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.urbroute.captain.push.PushRouter
import com.urbroute.captain.push.PushTarget
import com.urbroute.captain.push.PushTokens
import com.urbroute.captain.ui.components.rememberNotificationPermission
import androidx.compose.runtime.snapshotFlow

/** Signed-in app: shared state, bottom tabs and every pushed screen. Port of iOS MainTabView. */
@Composable
fun MainGraph(user: DbUser) {
    val scope = rememberCoroutineScope()

    // TripsViewModel and DrivingController are proper ViewModels — they survive configuration changes.
    // Key by user.id so a new session gets fresh state without process death. The demo's sample driver has id 1,
    // which a real account can have too, so the key also says which data it holds.
    val session = "${if (DebugFlags.mockData) "sample" else "live"}-${user.id}"
    val trips: TripsViewModel = viewModel(
        key = "trips-$session",
        factory = viewModelFactory { initializer { TripsViewModel(TripRepository(user)) } },
    )
    val driving: DrivingController = viewModel(
        key = "driving-$session",
        factory = viewModelFactory {
            initializer {
                val service = if (DebugFlags.mockData) null else user.driverId?.let(::DriverStatusService)
                DrivingController(service)
            }
        },
    )
    val openTrips = remember(session) { OpenTripsBackend.forUser(user)?.let(::OpenTripsViewModel) }
    val shift = remember(session) { ShiftBackend.forUser(user)?.let(::ShiftViewModel) }
    val tripEarnings = remember(session) { TripEarningsRepository.forUser(user)?.let { TripEarningsViewModel(it) } }
    val settlements = remember(session) { SettlementBackend.forUser(user)?.let(::SettlementViewModel) }
    val support = remember(session) { SupportBackend.forUser(user)?.let(::SupportViewModel) }
    DisposableEffect(driving) { onDispose { driving.stop() } }

    var tab by rememberSaveable {
        mutableStateOf(
            when (DebugFlags.startTab) {
                "trips" -> Tab.Trips
                "open" -> Tab.OpenTrips
                "account" -> Tab.Account
                else -> Tab.Home
            },
        )
    }
    val nav = rememberNavController()
    val navigator = remember(nav) { Navigator(nav) { tab = it } }

    LaunchedEffect(user.id) {
        trips.load()
    }
    LaunchedEffect(openTrips) { openTrips?.load() }
    LaunchedEffect(shift) { shift?.load() }
    LaunchedEffect(tripEarnings) { tripEarnings?.sync() }
    LaunchedEffect(settlements) { settlements?.load() }
    // Tickets load at startup for the Account tab's "new replies" badge.
    LaunchedEffect(support) { support?.load() }
    // Push: ask for notification permission once signed in (Flutter asked at launch and after sign-in), then save
    // this device's FCM token to `users.fcmToken`.
    val askNotifications = rememberNotificationPermission()
    LaunchedEffect(user.id) {
        if (!DebugFlags.mockData) askNotifications()
        PushTokens.register(user.id)
    }
    // Push tapped: open the trip it is about (or Open trips), with fresh lists.
    LaunchedEffect(user.id) {
        PushRouter.pending.filterNotNull().collect {
            PushRouter.consume()?.let { target -> openPush(target, trips, openTrips, navigator) }
        }
    }
    // Push received while the app is open: the trip lists reload.
    LaunchedEffect(user.id) {
        PushRouter.received.collect {
            trips.loadAsync()
            openTrips?.load()
        }
    }
    // Debug: `runTrip <id>` opens the trip run directly once trips are loaded.
    LaunchedEffect(Unit) {
        val id = DebugFlags.runTrip ?: return@LaunchedEffect
        snapshotFlow { trips.trip(id) }.first { it != null }
        navigator.runTrip(id)
    }
    // Debug: `openShiftHistory` opens Shift history directly, for screenshots.
    LaunchedEffect(Unit) {
        if (DebugFlags.openShiftHistory && shift != null) navigator.openShiftHistory()
    }
    // Debug: `openEarnings` opens Earnings directly, for screenshots.
    LaunchedEffect(Unit) {
        if (DebugFlags.openEarnings) navigator.openEarnings()
    }
    // Debug: `openSupport` / `openProfile` open Support or the Driver profile directly, for screenshots.
    LaunchedEffect(Unit) {
        if (DebugFlags.openSupport && support != null) navigator.openSupport()
        if (DebugFlags.openProfile) navigator.openProfile()
    }
    // Debug: `openTrip <id>` opens that trip's detail screen, for screenshots.
    LaunchedEffect(Unit) {
        DebugFlags.openTrip?.let { navigator.openTrip(it) }
    }

    CompositionLocalProvider(
        LocalUser provides user,
        LocalTrips provides trips,
        LocalDriving provides driving,
        LocalOpenTrips provides openTrips,
        LocalShift provides shift,
        LocalTripEarnings provides tripEarnings,
        LocalSettlements provides settlements,
        LocalSupport provides support,
        LocalNavigator provides navigator,
    ) {
        NavHost(
            nav,
            startDestination = Routes.TABS,
            modifier = Modifier.fillMaxSize().background(Brand.canvas),
            // Short slide instead of the library's 700 ms cross-fade, which made opening a trip feel slow.
            enterTransition = { slideInHorizontally(tween(260)) { it / 4 } + fadeIn(tween(200)) },
            exitTransition = { fadeOut(tween(160)) },
            popEnterTransition = { fadeIn(tween(200)) },
            popExitTransition = { slideOutHorizontally(tween(220)) { it / 4 } + fadeOut(tween(180)) },
        ) {
            composable(Routes.TABS) {
                TabsScaffold(tab, openTrips?.items?.size ?: 0, hasOpenTrips = openTrips != null, accountBadge = support?.needsReplyCount ?: 0) { tab = it }
            }
            composable(Routes.TRIP, listOf(navArgument("id") { type = NavType.LongType })) {
                TripDetailScreen(it.arguments?.getLong("id") ?: 0)
            }
            composable(Routes.RUN, listOf(navArgument("id") { type = NavType.LongType })) {
                TripRunScreen(it.arguments?.getLong("id") ?: 0)
            }
            composable(Routes.HISTORY) { HistoryScreen() }
            composable(Routes.SHIFT_HISTORY) { ShiftHistoryScreen() }
            composable(Routes.PROFILE) { ProfileScreen() }
            composable(Routes.PASSWORD) { ChangePasswordScreen() }
            composable(Routes.DOCUMENTS) { DocumentsScreen() }
            composable(Routes.MY_DOCUMENTS) { MyDocumentsScreen() }
            composable(Routes.VEHICLE) { VehicleDocumentsScreen(canSkip = false) }
            composable(Routes.DOCUMENT) {
                val kind = DriverDocumentKind.entries.firstOrNull { k -> k.name == it.arguments?.getString("kind") }
                    ?: DriverDocumentKind.ProfilePhoto
                DocumentCaptureScreen(kind, skipRequirement = null)
            }
            composable(Routes.SIGNATURE) { SignatureSetupScreen(isSetup = false) }
            composable(Routes.EARNINGS) { EarningsScreen() }
            composable(Routes.TRIP_EARNINGS, listOf(navArgument("id") { type = NavType.LongType })) {
                TripEarningsDetailScreen(it.arguments?.getLong("id") ?: 0)
            }
            composable(Routes.SETTLEMENT_INFO) { SettlementInfoScreen(settlements?.schedule ?: SettlementSchedule()) }
            composable(Routes.SUPPORT) { SupportScreen() }
            composable(Routes.TICKET, listOf(navArgument("id") { type = NavType.LongType })) {
                TicketDetailScreen(it.arguments?.getLong("id") ?: 0)
            }
        }
    }
}

/**
 * Opens what a tapped push is about. "Trip Available" goes to Open trips; any other trip push opens that trip
 * when it is one of the driver's trips, otherwise Open trips (if it is listed there) or the Trips tab.
 */
private suspend fun openPush(
    target: PushTarget,
    trips: TripsViewModel,
    openTrips: OpenTripsViewModel?,
    navigator: Navigator,
) {
    trips.load()
    openTrips?.load()
    val id = target.tripId
    when {
        target.openTrip && openTrips != null -> navigator.selectTab(Tab.OpenTrips)
        id != null && trips.trip(id) != null -> {
            navigator.selectTab(Tab.Trips)
            navigator.openTrip(id)
        }
        id != null && openTrips?.items?.any { it.tripId == id } == true -> navigator.selectTab(Tab.OpenTrips)
        else -> navigator.selectTab(Tab.Trips)
    }
}

@Composable
private fun TabsScaffold(tab: Tab, openCount: Int, hasOpenTrips: Boolean, accountBadge: Int = 0, select: (Tab) -> Unit) {
    val haptics = LocalHapticFeedback.current
    val tabs = Tab.entries.filter { it != Tab.OpenTrips || hasOpenTrips }
    Scaffold(
        containerColor = Brand.canvas,
        // Screens handle the status bar themselves (the Home map runs under it).
        contentWindowInsets = androidx.compose.foundation.layout.WindowInsets(0),
        bottomBar = {
            // Solid bar: the map and the trips panel never show through it.
            NavigationBar(containerColor = Brand.canvas) {
                tabs.forEach { item ->
                    NavigationBarItem(
                        selected = tab == item,
                        onClick = {
                            if (tab != item) haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                            select(item)
                        },
                        icon = {
                            val icon = when (item) {
                                Tab.Home -> Icons.Filled.Map
                                Tab.Trips -> Icons.AutoMirrored.Filled.ListAlt
                                Tab.OpenTrips -> Icons.Filled.FrontHand
                                Tab.Account -> Icons.Filled.AccountCircle
                            }
                            if (item == Tab.OpenTrips && openCount > 0) {
                                BadgedBox(badge = { Badge(containerColor = Brand.danger) { Text("$openCount") } }) { Icon(icon, null) }
                            } else if (item == Tab.Account && accountBadge > 0) {
                                // Support tickets the office replied to (iOS `.badge(support.needsReplyCount)`).
                                BadgedBox(badge = { Badge(containerColor = Brand.danger) { Text("$accountBadge") } }) { Icon(icon, null) }
                            } else {
                                Icon(icon, null)
                            }
                        },
                        label = { Text(item.title, style = AppFont.medium(12)) },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = Brand.ink, selectedTextColor = Brand.ink,
                            indicatorColor = Brand.yellow.copy(alpha = 0.35f),
                            unselectedIconColor = Brand.muted, unselectedTextColor = Brand.muted,
                        ),
                        modifier = Modifier.testTag("tab-${item.name}"),
                    )
                }
            }
        },
    ) { inner ->
        Box(Modifier.fillMaxSize().padding(bottom = inner.calculateBottomPadding())) {
            AnimatedContent(tab, transitionSpec = { fadeIn() togetherWith fadeOut() }, label = "tab") { current ->
                when (current) {
                    Tab.Home -> HomeScreen()
                    Tab.Trips -> TripsScreen()
                    Tab.OpenTrips -> OpenTripsScreen()
                    Tab.Account -> AccountScreen()
                }
            }
        }
    }
}
