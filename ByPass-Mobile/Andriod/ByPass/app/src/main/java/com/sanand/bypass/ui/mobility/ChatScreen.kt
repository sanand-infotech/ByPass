package com.sanand.bypass.ui.mobility

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.MyLocation
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.sanand.bypass.data.api.PortalApiException
import com.sanand.bypass.data.mobility.ChatApi
import com.sanand.bypass.data.mobility.ChatMessage
import com.sanand.bypass.data.mobility.ChatRules
import com.sanand.bypass.data.mobility.ChatTarget
import com.sanand.bypass.location.Geo
import com.sanand.bypass.push.MobilityPush
import com.sanand.bypass.ui.account.ErrorText
import com.sanand.bypass.ui.components.ByPassTopBar
import com.sanand.bypass.ui.components.rememberLocationPermission
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Radius
import com.sanand.bypass.ui.theme.Spacing
import com.sanand.bypass.ui.trips.openDirections
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private val TIME = DateTimeFormatter.ofPattern("h:mm a")

private class NoLocation : Exception("Couldn't find your location. Try again outside or near a window.")

/**
 * The trip chat between the pilot and the passenger or sender. Fetches new messages every 3 seconds, and at once when a
 * chat push arrives. Quick replies send in one tap; "Share location" sends where this phone is now.
 */
@Composable
fun ChatScreen(target: ChatTarget, fallbackTitle: String, onClose: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val askLocation = rememberLocationPermission()
    var title by remember { mutableStateOf(fallbackTitle) }
    var messages by remember { mutableStateOf<List<ChatMessage>>(emptyList()) }
    var open by remember { mutableStateOf(true) }
    var loaded by remember { mutableStateOf(false) }
    var missing by remember { mutableStateOf(false) }
    var draft by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val list = rememberLazyListState()
    BackHandler { onClose() }

    suspend fun refresh() {
        try {
            val chat = ChatApi.load(target, messages.lastOrNull()?.id ?: 0)
            if (chat == null) {
                missing = true
            } else {
                missing = false
                title = chat.title
                open = chat.open
                messages = ChatRules.merge(messages, chat.messages)
            }
            loaded = true
        } catch (e: Exception) {
            if (!loaded) error = rideError(e)
        }
    }
    LaunchedEffect(target) {
        while (true) {
            refresh()
            delay(3_000)
        }
    }
    LaunchedEffect(target) {
        MobilityPush.events
            .filter { it.type == "message" && (if (target.quick) it.requestId == target.id else it.rideId == target.id) }
            .collect { refresh() }
    }
    LaunchedEffect(messages.size) { if (messages.isNotEmpty()) list.animateScrollToItem(messages.size - 1) }

    fun send(key: String, call: suspend () -> Unit) {
        if (sending != null) return
        sending = key
        error = null
        scope.launch {
            try {
                call()
                refresh()
            } catch (e: Exception) {
                error = if (e is NoLocation) e.message else rideError(e)
                if ((e as? PortalApiException)?.code == "chat_closed") open = false
            } finally {
                sending = null
            }
        }
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas).statusBarsPadding().imePadding()) {
        ByPassTopBar(title, onBack = onClose)
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                !loaded && error == null -> CircularProgressIndicator(Modifier.align(Alignment.Center).size(28.dp), strokeWidth = 2.dp, color = Brand.primary)
                missing -> Text(
                    "The chat opens once a pilot accepts.",
                    style = AppFont.regular(15), color = Brand.muted, modifier = Modifier.align(Alignment.Center).padding(Spacing.xl),
                )
                messages.isEmpty() && loaded -> Text(
                    "No messages yet. Say where you are, or tap a quick reply.",
                    style = AppFont.regular(15), color = Brand.muted, modifier = Modifier.align(Alignment.Center).padding(Spacing.xl),
                )
                else -> LazyColumn(
                    state = list,
                    modifier = Modifier.fillMaxSize().testTag("chat-messages"),
                    verticalArrangement = Arrangement.spacedBy(Spacing.s),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = Spacing.l, vertical = Spacing.m),
                ) {
                    items(messages, key = { it.id }) { m -> Bubble(m, onOpenLocation = { openDirections(context, "${m.lat},${m.lng}") }) }
                }
            }
        }

        Column(
            Modifier.fillMaxWidth().background(Brand.surface).navigationBarsPadding().padding(vertical = Spacing.s),
            verticalArrangement = Arrangement.spacedBy(Spacing.s),
        ) {
            ErrorText(error, Modifier.padding(horizontal = Spacing.l).testTag("chat-error"))
            if (!open) {
                Text(
                    "This chat has closed. Chats close 24 hours after the trip.",
                    style = AppFont.regular(14), color = Brand.muted, modifier = Modifier.padding(horizontal = Spacing.l, vertical = Spacing.s).testTag("chat-closed"),
                )
                return@Column
            }
            if (missing) return@Column
            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = Spacing.l),
                horizontalArrangement = Arrangement.spacedBy(Spacing.s),
            ) {
                ChatChip("Share location", Icons.Outlined.MyLocation, busy = sending == "location", modifier = Modifier.testTag("chat-share-location")) {
                    askLocation { granted ->
                        if (!granted) {
                            error = "Allow location to share where you are."
                        } else {
                            send("location") {
                                when (val fix = Geo.fix()) {
                                    is Geo.Fix.Success -> ChatApi.location(target, fix.location.latitude, fix.location.longitude)
                                    else -> throw NoLocation()
                                }
                            }
                        }
                    }
                }
                ChatRules.QUICK_REPLIES.forEachIndexed { i, reply ->
                    ChatChip(reply, null, busy = sending == reply, modifier = Modifier.testTag("chat-quick-$i")) {
                        send(reply) { ChatApi.quickReply(target, reply) }
                    }
                }
            }
            Row(
                Modifier.fillMaxWidth().padding(horizontal = Spacing.l),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Spacing.s),
            ) {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it.take(ChatRules.MAX_LENGTH) },
                    placeholder = { Text("Message", style = AppFont.regular(16), color = Brand.muted) },
                    textStyle = AppFont.regular(16).copy(color = Brand.ink),
                    maxLines = 4,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(onSend = {
                        val text = draft.trim()
                        if (text.isNotEmpty()) send("text") { ChatApi.send(target, text); draft = "" }
                    }),
                    shape = RoundedCornerShape(Radius.control),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = Brand.primary,
                        unfocusedBorderColor = Brand.border,
                        focusedContainerColor = Brand.canvas,
                        unfocusedContainerColor = Brand.canvas,
                        cursorColor = Brand.ink,
                    ),
                    modifier = Modifier.weight(1f).testTag("chat-input"),
                )
                IconButton(
                    onClick = {
                        val text = draft.trim()
                        if (text.isNotEmpty()) send("text") { ChatApi.send(target, text); draft = "" }
                    },
                    enabled = draft.isNotBlank() && sending == null,
                    modifier = Modifier.size(48.dp).clip(CircleShape).background(if (draft.isNotBlank()) Brand.primary else Brand.border)
                        .testTag("chat-send").semantics { contentDescription = "Send" },
                ) {
                    if (sending == "text") {
                        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = Brand.onPrimary)
                    } else {
                        Icon(Icons.AutoMirrored.Filled.Send, null, tint = Brand.onPrimary, modifier = Modifier.size(20.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun Bubble(m: ChatMessage, onOpenLocation: () -> Unit) {
    val time = m.createdAt?.atZone(ZoneId.systemDefault())?.format(TIME).orEmpty()
    Row(Modifier.fillMaxWidth(), horizontalArrangement = if (m.mine) Arrangement.End else Arrangement.Start) {
        Column(
            Modifier
                .widthIn(max = 300.dp)
                .clip(RoundedCornerShape(18.dp, 18.dp, if (m.mine) 4.dp else 18.dp, if (m.mine) 18.dp else 4.dp))
                .background(if (m.mine) Brand.primary else Brand.surface)
                .then(if (m.kind == "location" && m.lat != null) Modifier.clickable(onClick = onOpenLocation) else Modifier)
                .padding(horizontal = Spacing.m, vertical = Spacing.s)
                .testTag("chat-bubble-${m.id}"),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            val ink = if (m.mine) Brand.onPrimary else Brand.ink
            if (!m.mine) Text(m.senderName, style = AppFont.semibold(12), color = Brand.info)
            if (m.kind == "location") {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                    Icon(Icons.Outlined.LocationOn, null, tint = ink, modifier = Modifier.size(18.dp))
                    Text(if (m.lat != null) "Shared location · tap to open" else "Shared location", style = AppFont.medium(15), color = ink)
                }
            } else {
                Text(m.body.orEmpty(), style = AppFont.regular(15), color = ink)
            }
            Text(time, style = AppFont.regular(11), color = ink.copy(alpha = 0.7f), modifier = Modifier.align(Alignment.End))
        }
    }
}

@Composable
private fun ChatChip(text: String, icon: androidx.compose.ui.graphics.vector.ImageVector?, busy: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Row(
        modifier
            .clip(CircleShape)
            .background(Brand.canvas)
            .clickable(enabled = !busy, onClick = onClick)
            .padding(horizontal = Spacing.m, vertical = Spacing.s),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.xs),
    ) {
        if (busy) CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp, color = Brand.ink)
        else if (icon != null) Icon(icon, null, tint = Brand.ink, modifier = Modifier.size(16.dp))
        Text(text, style = AppFont.medium(14), color = Brand.ink)
    }
}
