package com.sanand.bypass.ui.account

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.HelpOutline
import androidx.compose.material.icons.filled.Badge
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Contrast
import androidx.compose.material.icons.filled.DeleteForever
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.Gavel
import androidx.compose.material.icons.filled.PrivacyTip
import androidx.compose.material.icons.filled.Science
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.DirectionsCar
import androidx.compose.material.icons.filled.Draw
import androidx.compose.material.icons.filled.Error
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.LockReset
import androidx.compose.material.icons.filled.MonetizationOn
import androidx.compose.material.icons.filled.Support
import androidx.compose.material.icons.filled.UnfoldMore
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.sanand.bypass.BuildConfig
import com.sanand.bypass.ByPassApp
import com.sanand.bypass.core.AppConfig
import com.sanand.bypass.data.DriverRequirement
import com.sanand.bypass.data.mobility.AppMode
import com.sanand.bypass.ui.mobility.RoleSwitcherSheet
import com.sanand.bypass.ui.state.ShiftViewModel
import androidx.compose.runtime.collectAsState
import com.sanand.bypass.ui.components.Card
import com.sanand.bypass.ui.components.StatusBadge
import com.sanand.bypass.ui.components.appear
import com.sanand.bypass.ui.nav.LocalNavigator
import com.sanand.bypass.ui.state.DriverSession
import com.sanand.bypass.ui.state.LocalShift
import com.sanand.bypass.ui.state.LocalSupport
import com.sanand.bypass.ui.state.LocalUser
import com.sanand.bypass.ui.support.NewTicketSheet
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.AppearanceMode
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.launch
import com.sanand.bypass.ui.components.PullRefresh

/** Account tab. Port of iOS AccountView. */
@Composable
fun AccountScreen() {
    val user = LocalUser.current
    val navigator = LocalNavigator.current
    val shift = LocalShift.current
    val support = LocalSupport.current
    val context = LocalContext.current
    val uriHandler = LocalUriHandler.current
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()

    var activeSetup by remember { mutableStateOf<DriverRequirement?>(null) }
    var confirmSignOut by remember { mutableStateOf(false) }
    var showReport by remember { mutableStateOf(false) }
    var showDeleteAccount by remember { mutableStateOf(false) }
    val isDemo = ByPassApp.instance.auth.isDemo
    // Pilot/passenger side of this login; null in the demo or when the server doesn't offer it.
    val mobility by ByPassApp.instance.auth.mobility.collectAsState()
    var showSwitcher by remember { mutableStateOf(false) }
    fun open(url: String) { runCatching { uriHandler.openUri(url) } }
    var signingOut by remember { mutableStateOf(false) }
    val missing = DriverSession.missingRequirements(user)

    PullRefresh(
        onRefresh = {
            ByPassApp.instance.auth.reloadCurrentUser()
            DriverSession.refreshDocuments(user)
            support?.load()
        },
        modifier = Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding(),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.xl),
        ) {
            Text(
                "Account",
                style = AppFont.bold(32),
                color = Brand.ink,
                modifier = Modifier.padding(start = Spacing.l + Spacing.xs, top = Spacing.l),
            )

            if (isDemo) {
                Card(Modifier.padding(horizontal = Spacing.l).appear().testTag("account-demo-banner")) {
                    Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.Science, null, Modifier.size(20.dp), tint = Brand.info)
                        Text(
                            "Demo: sample trips and earnings. Nothing you do here is sent anywhere.",
                            style = AppFont.regular(13),
                            color = Brand.slate,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }

            if (missing.isNotEmpty()) {
                GroupSection("Complete your profile", modifier = Modifier.appear()) {
                    missing.forEachIndexed { index, requirement ->
                        if (index > 0) RowDivider()
                        ListRow(
                            onClick = { activeSetup = requirement },
                            modifier = Modifier.testTag("setup-${requirement.name}"),
                        ) {
                            Icon(Icons.Filled.Error, null, Modifier.size(22.dp), tint = Brand.warning)
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text("Missing: ${requirement.title}", style = AppFont.semibold(15), color = Brand.ink)
                                Text("Required before you can start an assigned trip", style = AppFont.regular(12), color = Brand.muted)
                            }
                        }
                    }
                }
            }

            GroupSection(modifier = Modifier.appear(40)) {
                ListRow(onClick = { navigator.openProfile() }, modifier = Modifier.testTag("account-profile-header")) {
                    Box(Modifier.size(58.dp).background(Brand.primary, CircleShape), contentAlignment = Alignment.Center) {
                        Text(initials(user.name), style = AppFont.bold(20), color = Brand.onPrimary)
                    }
                    Column(Modifier.weight(1f).padding(vertical = Spacing.xs), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(user.name ?: "Driver", style = AppFont.semibold(17), color = Brand.ink)
                        Text(user.email ?: "", style = AppFont.regular(13), color = Brand.muted)
                        val vehicle = user.drivers.firstOrNull()?.vehicles?.firstOrNull()
                        if (vehicle != null) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                                Icon(Icons.Filled.DirectionsCar, null, Modifier.size(14.dp), tint = Brand.muted)
                                Text(
                                    listOfNotNull(vehicle.licensePlate?.takeIf { it.isNotBlank() }, vehicleDescription(vehicle))
                                        .joinToString(" · "),
                                    style = AppFont.regular(13),
                                    color = Brand.muted,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                }
            }

            GroupSection("Shift", modifier = Modifier.appear(80)) {
                IconRow(Icons.Filled.History, "Trip history", { navigator.openHistory() }, Modifier.testTag("account-trip-history"))
                if (shift != null) {
                    RowDivider()
                    IconRow(Icons.Filled.DirectionsCar, "Shift history", { navigator.openShiftHistory() }, Modifier.testTag("account-shift-history"))
                }
                RowDivider()
                IconRow(Icons.Filled.Description, "My documents & vehicle", { navigator.openMyDocuments() }, Modifier.testTag("account-documents"))
            }

            GroupSection("Account", modifier = Modifier.appear(120)) {
                IconRow(Icons.Filled.Badge, "Driver profile", { navigator.openProfile() }, Modifier.testTag("account-driver-profile"))
                RowDivider()
                IconRow(Icons.Filled.MonetizationOn, "Earnings", { navigator.openEarnings() }, Modifier.testTag("account-earnings"))
                RowDivider()
                IconRow(Icons.Filled.Draw, "Digital signature", { navigator.openSignature() }, Modifier.testTag("account-signature"))
                RowDivider()
                IconRow(Icons.Filled.LockReset, "Change password", { navigator.openChangePassword() }, Modifier.testTag("account-change-password"))
            }

            mobility?.takeIf { !isDemo }?.let { me ->
                GroupSection(
                    "Roles",
                    footer = if (me.modes.size > 1) "Use the same account as a passenger or pilot." else "Ride or drive with ByPass using this same account.",
                    modifier = Modifier.appear(140),
                ) {
                    IconRow(
                        Icons.Filled.UnfoldMore,
                        if (me.modes.size > 1) "Switch role" else "Become a passenger or pilot",
                        {
                            when {
                                shift?.status is ShiftViewModel.Status.OnShift -> showSwitcher = true
                                me.onboardingRequired -> ByPassApp.instance.auth.startOnboarding()
                                else -> showSwitcher = true
                            }
                        },
                        Modifier.testTag("account-switch-role"),
                    )
                }
            }

            GroupSection("Settings", modifier = Modifier.appear(160)) {
                AppearanceRow(
                    current = AppearanceMode.current,
                    onSelect = {
                        haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                        AppearanceMode.save(context, it)
                    },
                )
            }

            GroupSection("Support", modifier = Modifier.appear(200)) {
                if (support != null) {
                    ListRow(onClick = { navigator.openSupport() }, modifier = Modifier.testTag("support-tickets")) {
                        Icon(Icons.Filled.Support, null, Modifier.size(22.dp), tint = Brand.muted)
                        Text("Support tickets", style = AppFont.regular(16), color = Brand.ink, modifier = Modifier.weight(1f))
                        val replies = support.needsReplyCount
                        val open = support.activeTickets.size
                        if (replies > 0) {
                            StatusBadge("$replies new repl${if (replies == 1) "y" else "ies"}", Brand.warning)
                        } else if (open > 0) {
                            Text("$open open", style = AppFont.regular(13), color = Brand.muted)
                        }
                    }
                    RowDivider()
                }
                if (support != null) {
                    IconRow(Icons.Filled.Flag, "Report a problem", { showReport = true }, Modifier.testTag("account-report"))
                    RowDivider()
                }
                AppConfig.supportEmail?.let { email ->
                    IconRow(
                        Icons.Filled.Email, "Email support",
                        { emailSupport(context, email, "ByPass support") },
                        Modifier.testTag("account-email-support"),
                        chevron = false,
                    )
                    RowDivider()
                }
                IconRow(
                    Icons.AutoMirrored.Filled.HelpOutline, "Help website",
                    { open(AppConfig.helpUrl) },
                    Modifier.testTag("account-help"),
                    chevron = false,
                )
            }

            GroupSection("Privacy", modifier = Modifier.appear(220)) {
                IconRow(Icons.Filled.PrivacyTip, "Privacy policy", { open(AppConfig.privacyUrl) }, Modifier.testTag("account-privacy"), chevron = false)
                RowDivider()
                IconRow(Icons.Filled.Gavel, "Terms of service", { open(AppConfig.termsUrl) }, Modifier.testTag("account-terms"), chevron = false)
                // Also in the demo (sample support inbox), so reviewers can see the whole flow.
                RowDivider()
                ListRow(onClick = { showDeleteAccount = true }, modifier = Modifier.testTag("account-delete")) {
                    Icon(Icons.Filled.DeleteForever, null, Modifier.size(22.dp), tint = Brand.danger)
                    Text("Delete account", style = AppFont.regular(16), color = Brand.danger, modifier = Modifier.weight(1f))
                }
            }

            GroupSection("About", modifier = Modifier.appear(240)) {
                LabeledRow("Version") { Text(BuildConfig.VERSION_NAME, style = AppFont.regular(15), color = Brand.muted) }
                RowDivider()
                LabeledRow("Build") { Text(BuildConfig.VERSION_CODE.toString(), style = AppFont.regular(15), color = Brand.muted) }
            }

            GroupSection(modifier = Modifier.appear(280)) {
                SectionButtonRow(
                    if (isDemo) "Exit demo" else "Sign out",
                    onClick = { confirmSignOut = true },
                    busy = signingOut,
                    color = Brand.danger,
                    modifier = Modifier.testTag("account-sign-out"),
                )
            }
        }
    }

    val me = mobility
    if (showSwitcher && me != null) {
        RoleSwitcherSheet(
            me = me,
            current = AppMode.Organization,
            onDismiss = { showSwitcher = false },
            leaveBlockedReason = if (shift?.status is ShiftViewModel.Status.OnShift) "Pull in to end your shift before switching role." else null,
        )
    }

    activeSetup?.let { requirement ->
        AccountSheet(onDismiss = { activeSetup = null }) { close ->
            SetupStepContent(requirement, user, Presentation.Sheet, onClose = close)
        }
    }

    if (showReport && support != null) {
        NewTicketSheet(
            support = support,
            onDismiss = { showReport = false },
            onCreated = { ticket -> navigator.openTicket(ticket.id) },
        )
    }

    if (showDeleteAccount) {
        DeleteAccountSheet(
            support = support,
            user = user,
            onOpenTicket = { id -> navigator.openTicket(id) },
            onDismiss = { showDeleteAccount = false },
        )
    }

    if (confirmSignOut) {
        AlertDialog(
            onDismissRequest = { confirmSignOut = false },
            title = { Text(if (isDemo) "Exit the demo?" else "Sign out?", style = AppFont.semibold(17)) },
            text = {
                Text(
                    if (isDemo) "You'll go back to the sign-in screen." else "You will need your email and password to sign in again.",
                    style = AppFont.regular(14),
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmSignOut = false
                        signingOut = true
                        haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                        scope.launch { ByPassApp.instance.auth.signOut() }
                    },
                    modifier = Modifier.testTag("account-sign-out-confirm"),
                ) { Text(if (isDemo) "Exit demo" else "Sign out", style = AppFont.semibold(15), color = Brand.danger) }
            },
            dismissButton = {
                TextButton(onClick = { confirmSignOut = false }) { Text("Cancel", style = AppFont.semibold(15), color = Brand.ink) }
            },
            containerColor = Brand.surface,
        )
    }
}

/** Appearance picker (iOS menu-style Picker). The theme follows the choice immediately. */
@Composable
private fun AppearanceRow(current: AppearanceMode, onSelect: (AppearanceMode) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        ListRow(onClick = { expanded = true }, chevron = false, modifier = Modifier.testTag("account-appearance")) {
            Icon(Icons.Filled.Contrast, null, Modifier.size(22.dp), tint = Brand.muted)
            Text("Appearance", style = AppFont.regular(16), color = Brand.ink, modifier = Modifier.weight(1f))
            Text(current.title, style = AppFont.regular(15), color = Brand.muted)
            Icon(Icons.Filled.UnfoldMore, null, Modifier.size(16.dp), tint = Brand.muted)
        }
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            containerColor = Brand.surface,
        ) {
            AppearanceMode.entries.forEach { mode ->
                DropdownMenuItem(
                    text = { Text(mode.title, style = AppFont.regular(15), color = Brand.ink) },
                    leadingIcon = {
                        if (mode == current) Icon(Icons.Filled.Check, null, tint = Brand.ink) else Box(Modifier.size(24.dp))
                    },
                    onClick = {
                        expanded = false
                        if (mode != current) onSelect(mode)
                    },
                    modifier = Modifier.testTag("appearance-${mode.name}"),
                )
            }
        }
    }
}
