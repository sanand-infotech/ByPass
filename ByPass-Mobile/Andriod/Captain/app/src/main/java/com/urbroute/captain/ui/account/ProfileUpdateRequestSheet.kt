package com.urbroute.captain.ui.account

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.data.support.ProfileField
import com.urbroute.captain.data.support.SupportError
import com.urbroute.captain.ui.components.Card
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.components.StatusBadge
import com.urbroute.captain.ui.components.pressable
import com.urbroute.captain.ui.earnings.EarningsDates
import com.urbroute.captain.ui.state.SupportViewModel
import com.urbroute.captain.ui.support.DropdownField
import com.urbroute.captain.ui.support.color
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** What the driver's profile shows now for [field], or null when nothing is on file. */
internal fun currentProfileValue(field: ProfileField, user: DbUser): String? {
    val driver = user.drivers.firstOrNull()
    val raw = when (field) {
        ProfileField.Name -> user.name
        ProfileField.Mobile -> user.mobile
        ProfileField.AlternatePhone -> driver?.alternatePhone
        ProfileField.Email -> user.email
        ProfileField.BloodGroup -> driver?.bloodGroup
    }
    return raw?.takeIf { it.isNotEmpty() }
}

/**
 * Ask the office to update or correct a profile detail. Nothing changes until they approve it. When a request
 * for the chosen detail is already waiting, it shows that instead of the form. Port of iOS `ProfileUpdateRequestView`.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileUpdateRequestSheet(support: SupportViewModel, user: DbUser, initialField: ProfileField, onDismiss: () -> Unit) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    var field by remember { mutableStateOf(initialField) }
    var value by remember { mutableStateOf("") }
    var reason by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var sent by remember { mutableStateOf(false) }
    var focused by remember { mutableStateOf(false) }

    val current = currentProfileValue(field, user)
    val pending = support.pendingRequest(field)
    val problem = if (value.isEmpty()) null else field.problem(value, current)
    val canSend = value.isNotEmpty() && field.problem(value, current) == null && pending == null && !sending
    val close: () -> Unit = { scope.launch { sheetState.hide() }.invokeOnCompletion { onDismiss() } }

    fun send() {
        scope.launch {
            sending = true
            errorText = null
            try {
                support.requestChange(field, current, value, reason)
                sent = true
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                errorText = (e as? SupportError)?.message ?: "Could not send your request. Check your connection and try again."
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
                title = { Text(if (sent) "Request sent" else "Update my details", style = AppFont.semibold(17), color = Brand.ink) },
                navigationIcon = {
                    TextButton(onClick = close, modifier = Modifier.testTag("sheet-close")) {
                        Text(if (sent) "Done" else "Cancel", style = AppFont.regular(16), color = Brand.info)
                    }
                },
                windowInsets = WindowInsets(0),
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Brand.canvas),
            )
            AnimatedContent(sent, transitionSpec = { fadeIn() togetherWith fadeOut() }, label = "request", modifier = Modifier.weight(1f)) { done ->
                if (done) {
                    Column(
                        Modifier.fillMaxSize().padding(Spacing.xl).testTag("profile-request-sent"),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(Spacing.m, Alignment.CenterVertically),
                    ) {
                        Icon(Icons.Filled.Verified, null, Modifier.size(56.dp), tint = Brand.success)
                        Text("Sent for approval", style = AppFont.bold(20), color = Brand.ink)
                        Text(
                            "The office will review your new ${field.title.lowercase()}. Your profile shows the change once it's approved.",
                            style = AppFont.regular(14),
                            color = Brand.muted,
                            textAlign = TextAlign.Center,
                        )
                    }
                    return@AnimatedContent
                }
                Column(Modifier.fillMaxSize()) {
                    Column(
                        Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(Spacing.l),
                        verticalArrangement = Arrangement.spacedBy(Spacing.l),
                    ) {
                        Card(Modifier.fillMaxWidth()) {
                            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                                Icon(Icons.Filled.VerifiedUser, null, Modifier.size(18.dp), tint = Brand.slate)
                                Text(
                                    "The office checks every change before it appears on your profile. Your current details stay in use until then.",
                                    style = AppFont.regular(13),
                                    color = Brand.slate,
                                )
                            }
                        }

                        Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                            Label("What to update")
                            Box(Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.control))) {
                                DropdownField(
                                    selectedText = field.title,
                                    options = ProfileField.entries,
                                    optionText = { it.title },
                                    onSelect = {
                                        if (it != field) {
                                            field = it
                                            value = ""
                                            errorText = null
                                        }
                                    },
                                    tag = "profile-field-picker",
                                    optionTag = { "profile-field-${it.raw}" },
                                )
                            }
                        }

                        Column(verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                            Label("On file now")
                            Text(current ?: "Not on file", style = AppFont.semibold(16), color = if (current == null) Brand.muted else Brand.ink)
                        }

                        if (pending != null) {
                            Card(Modifier.fillMaxWidth().testTag("profile-request-pending")) {
                                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    StatusBadge(pending.status.title, pending.status.color(Brand))
                                    Text(
                                        "You asked to change this to \"${pending.requestedValue}\" on ${EarningsDates.date(pending.createdAt)}. " +
                                            "Wait for the office to review it before asking again.",
                                        style = AppFont.regular(13),
                                        color = Brand.slate,
                                    )
                                }
                            }
                        } else {
                            Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                                Label("New ${field.title.lowercase()}")
                                if (field == ProfileField.BloodGroup) {
                                    BloodGroupGrid(value) { value = it }
                                } else {
                                    val shape = RoundedCornerShape(Radius.control)
                                    val stroke = when {
                                        problem != null -> Brand.danger
                                        focused -> Brand.yellow
                                        else -> Brand.border
                                    }
                                    Box(
                                        Modifier
                                            .fillMaxWidth()
                                            .background(Brand.surface, shape)
                                            .border(1.5.dp, stroke, shape)
                                            .padding(Spacing.m),
                                    ) {
                                        if (value.isEmpty()) Text(placeholder(field), style = AppFont.semibold(16), color = Brand.muted)
                                        BasicTextField(
                                            value = value,
                                            onValueChange = { value = it },
                                            textStyle = AppFont.semibold(16).copy(color = Brand.ink),
                                            cursorBrush = SolidColor(Brand.yellow),
                                            singleLine = true,
                                            keyboardOptions = KeyboardOptions(
                                                capitalization = if (field == ProfileField.Name) KeyboardCapitalization.Words else KeyboardCapitalization.None,
                                                autoCorrectEnabled = field == ProfileField.Name,
                                                keyboardType = when (field) {
                                                    ProfileField.Mobile, ProfileField.AlternatePhone -> KeyboardType.Phone
                                                    ProfileField.Email -> KeyboardType.Email
                                                    else -> KeyboardType.Text
                                                },
                                            ),
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .onFocusChanged { focused = it.isFocused }
                                                .testTag("profile-new-value"),
                                        )
                                    }
                                }
                                if (problem != null) {
                                    Text(problem, style = AppFont.regular(12), color = Brand.danger)
                                } else if (field == ProfileField.Email) {
                                    Text(
                                        "This is the email on your profile. The office updates your sign-in email separately if needed.",
                                        style = AppFont.regular(12),
                                        color = Brand.muted,
                                    )
                                }
                            }

                            Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                                Label("Reason (optional)")
                                Box(Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.control)).padding(Spacing.m)) {
                                    if (reason.isEmpty()) Text("e.g. spelling mistake, new number", style = AppFont.regular(15), color = Brand.muted)
                                    BasicTextField(
                                        value = reason,
                                        onValueChange = { reason = it },
                                        textStyle = AppFont.regular(15).copy(color = Brand.ink),
                                        cursorBrush = SolidColor(Brand.yellow),
                                        minLines = 2,
                                        maxLines = 4,
                                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                                        modifier = Modifier.fillMaxWidth().testTag("profile-reason"),
                                    )
                                }
                            }
                        }

                        errorText?.let {
                            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Filled.Warning, null, Modifier.size(16.dp), tint = Brand.danger)
                                Text(it, style = AppFont.regular(13), color = Brand.danger)
                            }
                        }
                    }
                    Box(Modifier.fillMaxWidth().background(Brand.surface).navigationBarsPadding().padding(horizontal = Spacing.l, vertical = Spacing.m)) {
                        PrimaryButton(
                            "Send for approval",
                            onClick = ::send,
                            enabled = canSend,
                            busy = sending,
                            modifier = Modifier.testTag("profile-request-send"),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Label(text: String) {
    Text(text, style = AppFont.semibold(13), color = Brand.muted)
}

/** Eight blood groups, four per row. */
@Composable
private fun BloodGroupGrid(selected: String, onSelect: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
        ProfileField.BLOOD_GROUPS.chunked(4).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                row.forEach { group ->
                    val on = selected == group
                    val shape = RoundedCornerShape(10.dp)
                    Box(
                        Modifier
                            .weight(1f)
                            .defaultMinSize(minHeight = 44.dp)
                            .background(if (on) Brand.yellow else Brand.surface, shape)
                            .then(if (on) Modifier else Modifier.border(1.dp, Brand.border, shape))
                            .pressable({ onSelect(group) })
                            .testTag("blood-$group"),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(group, style = AppFont.semibold(15), color = if (on) Brand.onYellow else Brand.ink)
                    }
                }
            }
        }
    }
}

private fun placeholder(field: ProfileField): String = when (field) {
    ProfileField.Name -> "First and last name"
    ProfileField.Mobile, ProfileField.AlternatePhone -> "+1 415 555 0100"
    ProfileField.Email -> "name@example.com"
    ProfileField.BloodGroup -> ""
}
