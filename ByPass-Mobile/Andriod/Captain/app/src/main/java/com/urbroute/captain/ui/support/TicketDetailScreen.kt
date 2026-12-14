package com.urbroute.captain.ui.support

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.MarkChatRead
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material.icons.outlined.Cancel
import androidx.compose.material.icons.outlined.Circle
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.support.SupportTicket
import com.urbroute.captain.data.support.TicketDetailsFormat
import com.urbroute.captain.data.support.TicketStatus
import com.urbroute.captain.ui.components.CaptainTopBar
import com.urbroute.captain.ui.components.Card
import com.urbroute.captain.ui.components.EmptyState
import com.urbroute.captain.ui.components.Hairline
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.components.pressable
import com.urbroute.captain.ui.earnings.EarningsDates
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.LocalSupport
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.Instant
import com.urbroute.captain.ui.components.PullRefresh

/**
 * One support ticket: status tracker, the form details, the conversation and a reply box.
 * "Mark as replied" shows only when the office answered; "Close ticket" asks first. Port of iOS `TicketDetailView`.
 */
@Composable
fun TicketDetailScreen(ticketId: Long) {
    val support = LocalSupport.current
    val navigator = LocalNavigator.current
    val focus = LocalFocusManager.current
    val scope = rememberCoroutineScope()
    val ticket = support?.ticket(ticketId)
    val thread = support?.messages?.get(ticketId).orEmpty()

    var reply by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var confirmClose by remember { mutableStateOf(false) }

    // Load the thread, then keep it fresh while the screen is open so the office's reply (or closing the
    // ticket) shows up without leaving and coming back. Stops once the ticket is closed.
    LaunchedEffect(ticketId) {
        while (true) {
            support?.loadMessages(ticketId)
            if (support?.ticket(ticketId)?.status == TicketStatus.Closed) break
            kotlinx.coroutines.delay(15_000)
            support?.refreshTickets()
        }
    }

    fun act(work: suspend () -> Unit) {
        scope.launch {
            sending = true
            errorText = null
            try {
                work()
                focus.clearFocus()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                errorText = (e as? com.urbroute.captain.data.support.SupportError)?.message
                    ?: "Could not update the ticket. Check your connection and try again."
            } finally {
                sending = false
            }
        }
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas).imePadding()) {
        CaptainTopBar(ticket?.reference ?: "Ticket", onBack = { navigator.back() })
        if (ticket == null || support == null) {
            EmptyState("Ticket not found", "Pull to refresh the list and try again.")
            return@Column
        }
        PullRefresh(
            onRefresh = {
                support.refreshTickets()
                support.loadMessages(ticketId)
            },
            modifier = Modifier.weight(1f).fillMaxWidth(),
        ) {
            Column(
                Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .then(if (ticket.status.isActive) Modifier else Modifier.navigationBarsPadding())
                    .padding(Spacing.l),
                verticalArrangement = Arrangement.spacedBy(Spacing.l),
            ) {
                Header(ticket)
                if (ticket.details.isNotEmpty() || ticket.tripId != null) DetailsCard(ticket)
                Conversation(ticket, thread.map { Bubble(it.body, it.createdAt, it.fromOffice) })
                errorText?.let {
                    Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.Warning, null, Modifier.size(16.dp), tint = Brand.danger)
                        Text(it, style = AppFont.regular(13), color = Brand.danger)
                    }
                }
            }
        }
        if (ticket.status.isActive) {
            Composer(
                ticket = ticket,
                reply = reply,
                onReplyChange = { reply = it },
                sending = sending,
                onSend = { act { support.reply(ticketId, reply); reply = "" } },
                onMarkReplied = { act { support.markReplied(ticketId) } },
                onClose = { confirmClose = true },
            )
        }
    }

    if (confirmClose) {
        AlertDialog(
            onDismissRequest = { confirmClose = false },
            title = { Text("Close this ticket?", style = AppFont.semibold(17)) },
            text = { Text("Close it when your problem is solved. You can raise a new ticket any time.", style = AppFont.regular(14)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmClose = false
                        act { support?.close(ticketId) }
                    },
                    modifier = Modifier.testTag("ticket-close-confirm"),
                ) { Text("Close ticket", style = AppFont.semibold(15), color = Brand.danger) }
            },
            dismissButton = {
                TextButton(onClick = { confirmClose = false }) { Text("Cancel", style = AppFont.semibold(15), color = Brand.ink) }
            },
            containerColor = Brand.surface,
            titleContentColor = Brand.ink,
            textContentColor = Brand.slate,
        )
    }
}

private data class Bubble(val body: String, val date: Instant, val fromOffice: Boolean)

@Composable
private fun Header(ticket: SupportTicket) {
    Card(Modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(ticket.category.icon, null, Modifier.size(16.dp), tint = Brand.muted)
                    Text(ticket.category.title, style = AppFont.medium(13), color = Brand.muted)
                }
                StatusBadge(ticket.status.title, ticket.status.color(Brand), Modifier.testTag("ticket-status"))
            }
            Text(ticket.subject, style = AppFont.bold(20), color = Brand.ink)
            Text("Raised ${EarningsDates.dateTime(ticket.createdAt)}", style = AppFont.regular(12), color = Brand.muted)
            StatusTracker(ticket.status, Modifier.padding(top = Spacing.xs))
            Text(ticket.status.explanation, style = AppFont.regular(13), color = Brand.slate)
            ticket.resolutionNote?.takeIf { it.isNotEmpty() }?.let {
                Text("Office note: $it", style = AppFont.regular(13), color = Brand.slate)
            }
        }
    }
}

/** Sent → Office replied → Closed, with the steps reached ticked. */
@Composable
private fun StatusTracker(status: TicketStatus, modifier: Modifier = Modifier) {
    val steps = listOf(
        "Sent" to true,
        "Office replied" to (status == TicketStatus.Answered || status == TicketStatus.Replied || status == TicketStatus.Closed),
        "Closed" to (status == TicketStatus.Closed),
    )
    Row(
        modifier.fillMaxWidth().semantics(mergeDescendants = true) {
            contentDescription = steps.joinToString(", ") { (title, done) -> "$title ${if (done) "done" else "not yet"}" }
        },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.xs),
    ) {
        steps.forEachIndexed { index, (title, done) ->
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    if (done) Icons.Filled.CheckCircle else Icons.Outlined.Circle,
                    null,
                    Modifier.size(14.dp),
                    tint = if (done) Brand.success else Brand.muted,
                )
                Text(title, style = AppFont.medium(12), color = if (done) Brand.ink else Brand.muted, maxLines = 1)
            }
            if (index < steps.size - 1) {
                Box(Modifier.weight(1f).height(2.dp).background(if (steps[index + 1].second) Brand.success else Brand.border))
            }
        }
    }
}

@Composable
private fun DetailsCard(ticket: SupportTicket) {
    Card(Modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
            CapsLabel("DETAILS")
            TicketDetailsFormat.rows(ticket).forEach { (title, value) ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
                    Text(title, style = AppFont.regular(14), color = Brand.muted)
                    SelectionContainer(Modifier.weight(1f)) {
                        Text(value, style = AppFont.medium(14), color = Brand.ink, textAlign = TextAlign.End, modifier = Modifier.fillMaxWidth())
                    }
                }
            }
        }
    }
}

@Composable
private fun Conversation(ticket: SupportTicket, thread: List<Bubble>) {
    Column(verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
        CapsLabel("CONVERSATION")
        BubbleView(Bubble(ticket.description, ticket.createdAt, fromOffice = false))
        thread.forEach { BubbleView(it) }
        if (thread.isEmpty() && ticket.status == TicketStatus.Open) {
            Text("No reply yet. You'll see the office's answer here.", style = AppFont.regular(13), color = Brand.muted)
        }
        if (ticket.status == TicketStatus.Closed) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.Lock, null, Modifier.size(14.dp), tint = Brand.muted)
                Text(
                    if (ticket.closedBy == "office") "Closed by the office" else "You closed this ticket",
                    style = AppFont.medium(13),
                    color = Brand.muted,
                )
            }
        }
    }
}

@Composable
private fun BubbleView(bubble: Bubble) {
    val shape = RoundedCornerShape(16.dp)
    Column(
        Modifier.fillMaxWidth().padding(start = if (bubble.fromOffice) 0.dp else 40.dp, end = if (bubble.fromOffice) 40.dp else 0.dp),
        horizontalAlignment = if (bubble.fromOffice) Alignment.Start else Alignment.End,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(if (bubble.fromOffice) "Office" else "You", style = AppFont.semibold(12), color = Brand.muted)
        SelectionContainer {
            Text(
                bubble.body,
                style = AppFont.regular(15),
                color = if (bubble.fromOffice) Brand.ink else Brand.onYellow,
                modifier = Modifier
                    .background(if (bubble.fromOffice) Brand.surface else Brand.yellow, shape)
                    .then(if (bubble.fromOffice) Modifier.border(1.dp, Brand.border, shape) else Modifier)
                    .padding(Spacing.m),
            )
        }
        Text(EarningsDates.dateTime(bubble.date), style = AppFont.regular(11), color = Brand.muted)
    }
}

@Composable
private fun Composer(
    ticket: SupportTicket,
    reply: String,
    onReplyChange: (String) -> Unit,
    sending: Boolean,
    onSend: () -> Unit,
    onMarkReplied: () -> Unit,
    onClose: () -> Unit,
) {
    val canSend = reply.isNotBlank() && !sending
    Hairline()
    Column(
        Modifier
            .fillMaxWidth()
            .background(Brand.surface)
            .navigationBarsPadding()
            .padding(horizontal = Spacing.l, vertical = Spacing.m),
        verticalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Box(
                Modifier
                    .weight(1f)
                    .background(Brand.canvas, RoundedCornerShape(18.dp))
                    .padding(horizontal = Spacing.m, vertical = 10.dp),
            ) {
                if (reply.isEmpty()) Text("Write a reply", style = AppFont.regular(15), color = Brand.muted)
                BasicTextField(
                    value = reply,
                    onValueChange = onReplyChange,
                    textStyle = AppFont.regular(15).copy(color = Brand.ink),
                    cursorBrush = SolidColor(Brand.yellow),
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth().testTag("ticket-reply-field"),
                )
            }
            Box(
                Modifier
                    .size(40.dp)
                    .alpha(if (canSend) 1f else 0.4f)
                    .background(Brand.yellow, CircleShape)
                    .pressable(onSend, enabled = canSend)
                    .semantics { contentDescription = "Send reply" }
                    .testTag("ticket-send"),
                contentAlignment = Alignment.Center,
            ) {
                if (sending) {
                    CircularProgressIndicator(Modifier.size(18.dp), color = Brand.onYellow, strokeWidth = 2.dp)
                } else {
                    Icon(Icons.Filled.ArrowUpward, null, Modifier.size(20.dp), tint = Brand.onYellow)
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            if (ticket.status == TicketStatus.Answered) {
                ActionPill("Mark as replied", Icons.Filled.MarkChatRead, "ticket-mark-replied", !sending, Modifier.weight(1f), onMarkReplied)
            }
            ActionPill("Close ticket", Icons.Outlined.Cancel, "ticket-close", !sending, Modifier.weight(1f), onClose)
        }
    }
}

@Composable
private fun ActionPill(title: String, icon: ImageVector, tag: String, enabled: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Row(
        modifier
            .defaultMinSize(minHeight = 36.dp)
            .background(Brand.surface, CircleShape)
            .border(1.dp, Brand.border, CircleShape)
            .pressable(onClick, enabled = enabled)
            .padding(horizontal = Spacing.m, vertical = Spacing.s)
            .testTag(tag),
        horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, Modifier.size(16.dp), tint = Brand.ink)
        Text(title, style = AppFont.semibold(13), color = Brand.ink)
    }
}
