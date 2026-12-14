package com.urbroute.captain.ui.support

import android.text.format.DateUtils
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.DirectionsCar
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.MonetizationOn
import androidx.compose.material.icons.filled.PhoneAndroid
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.Report
import androidx.compose.material.icons.filled.Sms
import androidx.compose.material.icons.filled.Support
import androidx.compose.material.icons.filled.UnfoldMore
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.support.ProfileRequestStatus
import com.urbroute.captain.data.support.SupportCategory
import com.urbroute.captain.data.support.SupportTicket
import com.urbroute.captain.data.support.TicketStatus
import com.urbroute.captain.ui.components.CaptainTopBar
import com.urbroute.captain.ui.components.Card
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.components.appear
import com.urbroute.captain.ui.components.pressable
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.LocalSupport
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.BrandColors
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.launch
import java.time.Instant

/** Support: open tickets first, then closed ones, and a button to raise a new ticket. Port of iOS `SupportView`. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SupportScreen() {
    val support = LocalSupport.current
    val navigator = LocalNavigator.current
    val uriHandler = LocalUriHandler.current
    val scope = rememberCoroutineScope()
    var showNew by rememberSaveable { mutableStateOf(false) }
    var showClosed by rememberSaveable { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }

    LaunchedEffect(support) { support?.load() }

    Column(Modifier.fillMaxSize().background(Brand.canvas)) {
        CaptainTopBar("Support", onBack = { navigator.back() })
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = {
                scope.launch {
                    refreshing = true
                    try { support?.load() } finally { refreshing = false }
                }
            },
            modifier = Modifier.fillMaxSize(),
        ) {
            Column(
                Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .navigationBarsPadding()
                    .padding(Spacing.l),
                verticalArrangement = Arrangement.spacedBy(Spacing.l),
            ) {
                NewTicketCard(enabled = support?.isEnabled == true) { showNew = true }

                if (support == null || !support.isEnabled) {
                    Notice("Support isn't set up for your company yet. Please call the office.")
                } else {
                    support.loadError?.let { Notice(it) }
                }

                if (support != null && support.isLoaded && support.isEnabled) {
                    SectionTitleRow("Open tickets", support.activeTickets.size)
                    if (support.activeTickets.isEmpty()) {
                        Card(Modifier.fillMaxWidth()) {
                            Text("No open tickets. Raise one above if you need help.", style = AppFont.regular(14), color = Brand.muted)
                        }
                    } else {
                        support.activeTickets.forEachIndexed { index, ticket ->
                            TicketRow(ticket, Modifier.appear(index * 30)) { navigator.openTicket(ticket.id) }
                        }
                    }

                    if (support.closedTickets.isNotEmpty()) {
                        val rotation by animateFloatAsState(if (showClosed) 180f else 0f, label = "chevron")
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .clickable { showClosed = !showClosed }
                                .padding(vertical = Spacing.xs)
                                .testTag("support-closed-toggle"),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(Spacing.s),
                        ) {
                            Text("Closed tickets", style = AppFont.semibold(15), color = Brand.ink)
                            Text("${support.closedTickets.size}", style = AppFont.semibold(13), color = Brand.muted, modifier = Modifier.weight(1f))
                            Icon(Icons.Filled.KeyboardArrowDown, null, Modifier.size(20.dp).rotate(rotation), tint = Brand.muted)
                        }
                        AnimatedVisibility(showClosed) {
                            Column(verticalArrangement = Arrangement.spacedBy(Spacing.l)) {
                                support.closedTickets.forEach { ticket ->
                                    TicketRow(ticket, Modifier.alpha(0.8f)) { navigator.openTicket(ticket.id) }
                                }
                            }
                        }
                    }
                } else if (support != null && !support.isLoaded) {
                    Box(Modifier.fillMaxWidth().padding(top = Spacing.xl), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = Brand.yellow)
                    }
                }

                Row(
                    Modifier
                        .clickable { runCatching { uriHandler.openUri("https://urbroute.com") } }
                        .padding(top = Spacing.s, bottom = Spacing.xs)
                        .testTag("support-help-website"),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(Spacing.s),
                ) {
                    Icon(Icons.Filled.Public, null, Modifier.size(18.dp), tint = Brand.info)
                    Text("Help website", style = AppFont.medium(14), color = Brand.info)
                }
            }
        }
    }

    if (showNew && support != null) {
        NewTicketSheet(
            support = support,
            onDismiss = { showNew = false },
            onCreated = { ticket -> navigator.openTicket(ticket.id) },
        )
    }
}

@Composable
private fun NewTicketCard(enabled: Boolean, onRaise: () -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.m), verticalAlignment = Alignment.CenterVertically) {
            IconTile(Icons.Filled.Support, highlighted = true, size = 40.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("Need help?", style = AppFont.semibold(16), color = Brand.ink)
                Text(
                    "Payments, passengers, trips, your vehicle or the app. The office replies here.",
                    style = AppFont.regular(13),
                    color = Brand.muted,
                )
            }
        }
        PrimaryButton(
            "Raise a ticket",
            onClick = onRaise,
            enabled = enabled,
            modifier = Modifier.padding(top = Spacing.m).testTag("support-new-ticket"),
        )
    }
}

@Composable
private fun SectionTitleRow(title: String, count: Int) {
    Row(Modifier.fillMaxWidth().padding(top = Spacing.xs), horizontalArrangement = Arrangement.spacedBy(Spacing.s), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = AppFont.semibold(15), color = Brand.ink)
        Text("$count", style = AppFont.semibold(13), color = Brand.muted)
    }
}

@Composable
private fun Notice(text: String) {
    Card(Modifier.fillMaxWidth()) {
        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Icon(Icons.Filled.Info, null, Modifier.size(18.dp), tint = Brand.slate)
            Text(text, style = AppFont.regular(14), color = Brand.slate)
        }
    }
}

/** One ticket in the list. Port of iOS `TicketRow`. */
@Composable
internal fun TicketRow(ticket: SupportTicket, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Card(
        modifier
            .fillMaxWidth()
            .pressable(onClick)
            .testTag("ticket-${ticket.id}"),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
            IconTile(ticket.category.icon, highlighted = false, size = 36.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.Top) {
                    Text(ticket.subject, style = AppFont.semibold(15), color = Brand.ink, maxLines = 2, modifier = Modifier.weight(1f))
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, Modifier.size(18.dp), tint = Brand.muted)
                }
                Text(
                    "${ticket.reference} · ${ticket.category.title} · ${relativeTime(ticket.lastMessageAt)}",
                    style = AppFont.regular(12),
                    color = Brand.muted,
                    maxLines = 1,
                )
                StatusBadge(ticket.status.title, ticket.status.color(Brand))
            }
        }
    }
}

// region Shared pieces

internal val SupportCategory.icon: ImageVector
    get() = when (this) {
        SupportCategory.Payment -> Icons.Filled.MonetizationOn
        SupportCategory.Passenger -> Icons.Filled.Report
        SupportCategory.Trip -> Icons.Filled.DirectionsCar
        SupportCategory.Vehicle -> Icons.Filled.Build
        SupportCategory.Documents -> Icons.Filled.Description
        SupportCategory.App -> Icons.Filled.PhoneAndroid
        SupportCategory.Other -> Icons.Filled.Sms
    }

/** Same mapping as iOS `TicketStatus.color`. */
internal fun TicketStatus.color(brand: BrandColors): Color = when (this) {
    TicketStatus.Open, TicketStatus.Replied -> brand.info
    TicketStatus.Answered -> brand.warning
    TicketStatus.Closed -> brand.muted
}

/** Same mapping as iOS `ProfileRequestStatus.color`. */
internal fun ProfileRequestStatus.color(brand: BrandColors): Color = when (this) {
    ProfileRequestStatus.Pending -> brand.warning
    ProfileRequestStatus.Approved -> brand.success
    ProfileRequestStatus.Rejected -> brand.danger
    ProfileRequestStatus.Cancelled -> brand.muted
}

/** "3 hours ago", "Yesterday" (iOS `.relative(presentation: .named)`). */
internal fun relativeTime(instant: Instant): String {
    val now = System.currentTimeMillis()
    if (now - instant.toEpochMilli() in 0 until DateUtils.MINUTE_IN_MILLIS) return "Just now"
    return DateUtils.getRelativeTimeSpanString(instant.toEpochMilli(), now, DateUtils.MINUTE_IN_MILLIS).toString()
}

/** Rounded icon square: yellow for the highlighted one, canvas otherwise. */
@Composable
internal fun IconTile(icon: ImageVector, highlighted: Boolean, size: Dp) {
    Box(
        Modifier.size(size).background(if (highlighted) Brand.yellow else Brand.canvas, RoundedCornerShape(10.dp)),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, null, Modifier.size(size * 0.5f), tint = if (highlighted) Brand.onYellow else Brand.ink)
    }
}

/** Small caps section label ("DETAILS", "CONVERSATION"). */
@Composable
internal fun CapsLabel(text: String, modifier: Modifier = Modifier) {
    Text(text, style = AppFont.semibold(11).copy(letterSpacing = androidx.compose.ui.unit.TextUnit(0.8f, androidx.compose.ui.unit.TextUnitType.Sp)), color = Brand.muted, modifier = modifier)
}

/** A titled form box (iOS `field(title:)`): caption above a bordered surface. */
@Composable
internal fun FormBox(title: String, modifier: Modifier = Modifier, padding: Dp = Spacing.m, content: @Composable ColumnScope.() -> Unit) {
    val shape = RoundedCornerShape(Radius.control)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
        Text(title, style = AppFont.semibold(13), color = Brand.muted)
        Column(
            Modifier.fillMaxWidth().background(Brand.surface, shape).border(1.dp, Brand.border, shape).padding(padding),
            content = content,
        )
    }
}

/**
 * Menu picker inside a [FormBox] (iOS `Picker` with `.menu` style): the current choice and an up/down chevron;
 * tapping opens a dropdown of [options]. [tag] is the test tag of the tappable field.
 */
@Composable
internal fun <T> DropdownField(
    selectedText: String,
    options: List<T>,
    optionText: (T) -> String,
    onSelect: (T) -> Unit,
    tag: String,
    modifier: Modifier = Modifier,
    placeholder: Boolean = false,
    optionTag: ((T) -> String)? = null,
) {
    var expanded by remember { mutableStateOf(false) }
    var width by remember { mutableStateOf(0) }
    val density = androidx.compose.ui.platform.LocalDensity.current
    Box(modifier.fillMaxWidth().onSizeChanged { width = it.width }) {
        Row(
            Modifier
                .fillMaxWidth()
                .clickable { expanded = true }
                .padding(Spacing.m)
                .testTag(tag),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Spacing.s),
        ) {
            Text(selectedText, style = AppFont.regular(15), color = if (placeholder) Brand.muted else Brand.ink, modifier = Modifier.weight(1f))
            Icon(Icons.Filled.UnfoldMore, null, Modifier.size(18.dp), tint = Brand.muted)
        }
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            containerColor = Brand.surface,
            // As wide as the field, so long trip labels stay on one line.
            modifier = Modifier.width(with(density) { width.toDp() }),
        ) {
            options.forEach { option ->
                DropdownMenuItem(
                    text = { Text(optionText(option), style = AppFont.regular(15), color = Brand.ink) },
                    onClick = {
                        expanded = false
                        onSelect(option)
                    },
                    modifier = optionTag?.let { Modifier.testTag(it(option)) } ?: Modifier,
                )
            }
        }
    }
}

// endregion
