package com.urbroute.captain.ui.nav

import androidx.compose.runtime.staticCompositionLocalOf
import androidx.navigation.NavHostController
import com.urbroute.captain.data.DriverDocumentKind

/** Bottom tabs, in display order. */
enum class Tab(val title: String) { Home("Home"), Trips("Trips"), OpenTrips("Open trips"), Account("Account") }

object Routes {
    const val TABS = "tabs"
    const val TRIP = "trip/{id}"
    const val RUN = "run/{id}"
    const val HISTORY = "history"
    const val SHIFT_HISTORY = "shiftHistory"
    const val PROFILE = "profile"
    const val PASSWORD = "password"
    const val DOCUMENTS = "documents"
    const val MY_DOCUMENTS = "myDocuments"
    const val VEHICLE = "vehicle"
    const val DOCUMENT = "document/{kind}"
    const val SIGNATURE = "signature"
    const val EARNINGS = "earnings"
    const val TRIP_EARNINGS = "tripEarnings/{id}"
    const val SETTLEMENT_INFO = "settlementInfo"
    const val SUPPORT = "support"
    const val TICKET = "ticket/{id}"
}

/** Navigation actions available to every screen through [LocalNavigator]. */
class Navigator(private val nav: NavHostController, private val selectTabAction: (Tab) -> Unit) {
    fun back() { nav.popBackStack() }
    /** Back to the tabs and switch to [tab]. */
    fun selectTab(tab: Tab) {
        nav.popBackStack(Routes.TABS, inclusive = false)
        selectTabAction(tab)
    }
    fun openTrip(id: Long) = nav.navigate("trip/$id") { launchSingleTop = true }
    /** Opens the step-by-step trip run. */
    fun runTrip(id: Long) = nav.navigate("run/$id") { launchSingleTop = true }
    fun openHistory() = nav.navigate(Routes.HISTORY)
    fun openShiftHistory() = nav.navigate(Routes.SHIFT_HISTORY)
    fun openProfile() = nav.navigate(Routes.PROFILE)
    fun openChangePassword() = nav.navigate(Routes.PASSWORD)
    fun openDocuments() = nav.navigate(Routes.DOCUMENTS)
    fun openMyDocuments() = nav.navigate(Routes.MY_DOCUMENTS) { launchSingleTop = true }
    fun openVehicleDocuments() = nav.navigate(Routes.VEHICLE)
    fun openDocument(kind: DriverDocumentKind) = nav.navigate("document/${kind.name}")
    fun openSignature() = nav.navigate(Routes.SIGNATURE)
    fun openEarnings() = nav.navigate(Routes.EARNINGS) { launchSingleTop = true }
    /** One trip's pay: settlement progress, transaction ID, early settlement and payment queries. */
    fun openTripEarnings(id: Long) = nav.navigate("tripEarnings/$id") { launchSingleTop = true }
    fun openSettlementInfo() = nav.navigate(Routes.SETTLEMENT_INFO) { launchSingleTop = true }
    /** Support tickets: open and closed tickets, and raising a new one. */
    fun openSupport() = nav.navigate(Routes.SUPPORT) { launchSingleTop = true }
    /** One support ticket: status, details and the conversation with the office. */
    fun openTicket(id: Long) = nav.navigate("ticket/$id") { launchSingleTop = true }
}

val LocalNavigator = staticCompositionLocalOf<Navigator> { error("No navigator") }
