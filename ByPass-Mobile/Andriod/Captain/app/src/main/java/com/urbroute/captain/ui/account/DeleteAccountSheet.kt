package com.urbroute.captain.ui.account

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MarkEmailRead
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.urbroute.captain.core.AppConfig
import com.urbroute.captain.data.AccountDeletion
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.data.support.SupportError
import com.urbroute.captain.data.support.SupportTicket
import com.urbroute.captain.ui.components.Card
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.components.SecondaryButton
import com.urbroute.captain.ui.state.SupportViewModel
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Account > Delete account. Sends the deletion request to the driver's office (see [AccountDeletion]); when a
 * request is already open it shows that one instead. Without support set up, it points to the office by email.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun DeleteAccountSheet(
    support: SupportViewModel?,
    user: DbUser,
    onOpenTicket: (Long) -> Unit,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var reason by remember { mutableStateOf("") }
    var understood by remember { mutableStateOf(false) }
    var sending by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var sent by remember { mutableStateOf<SupportTicket?>(null) }

    val pending = sent ?: support?.let { AccountDeletion.pending(it.tickets) }

    AccountSheet(onDismiss = { if (!sending) onDismiss() }) { close ->
        Column(Modifier.fillMaxSize().imePadding()) {
            CenterAlignedTopAppBar(
                title = { Text("Delete account", style = AppFont.semibold(17), color = Brand.ink) },
                navigationIcon = {
                    TextButton(onClick = close, enabled = !sending, modifier = Modifier.testTag("delete-account-close")) {
                        Text(if (pending != null) "Done" else "Cancel", style = AppFont.regular(16), color = Brand.info)
                    }
                },
                windowInsets = WindowInsets(0),
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Brand.canvas),
            )
            Column(
                Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(Spacing.l),
                verticalArrangement = Arrangement.spacedBy(Spacing.l),
            ) {
                when {
                    pending != null -> RequestSent(pending, onOpen = { close(); onOpenTicket(pending.id) })
                    support == null -> NoSupport(context)
                    else -> {
                        Card(Modifier.fillMaxWidth()) {
                            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                                Icon(Icons.Filled.Warning, null, Modifier.size(18.dp), tint = Brand.danger)
                                Text(
                                    "Your office manages driver accounts, so this sends them a request to delete yours.",
                                    style = AppFont.semibold(14),
                                    color = Brand.ink,
                                )
                            }
                        }
                        GroupSection("What happens") {
                            Column(Modifier.padding(Spacing.l), verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
                                AccountDeletion.whatHappens.forEach { line ->
                                    Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                                        Text("•", style = AppFont.regular(14), color = Brand.muted)
                                        Text(line, style = AppFont.regular(14), color = Brand.ink)
                                    }
                                }
                            }
                        }
                        GroupSection("Reason (optional)") {
                            FormField(
                                value = reason,
                                onValueChange = { reason = it.take(AccountDeletion.MAX_REASON) },
                                placeholder = "Tell the office why, if you like",
                                singleLine = false,
                                minLines = 3,
                                maxLines = 6,
                                enabled = !sending,
                                modifier = Modifier.testTag("delete-account-reason"),
                            )
                        }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(Spacing.s),
                        ) {
                            Checkbox(
                                checked = understood,
                                onCheckedChange = { understood = it },
                                enabled = !sending,
                                colors = CheckboxDefaults.colors(checkedColor = Brand.danger),
                                modifier = Modifier.testTag("delete-account-confirm"),
                            )
                            Text(
                                "I understand my account and personal details will be deleted.",
                                style = AppFont.regular(14),
                                color = Brand.ink,
                                modifier = Modifier.weight(1f),
                            )
                        }
                        ErrorText(errorText)
                        PrimaryButton(
                            "Request account deletion",
                            onClick = {
                                scope.launch {
                                    sending = true
                                    errorText = null
                                    try {
                                        sent = support.create(AccountDeletion.draft(reason, user.name, user.email))
                                    } catch (e: CancellationException) {
                                        throw e
                                    } catch (e: Exception) {
                                        errorText = (e as? SupportError)?.message
                                            ?: "Could not send your request. Check your connection and try again."
                                    } finally {
                                        sending = false
                                    }
                                }
                            },
                            enabled = understood,
                            busy = sending,
                            destructive = true,
                            modifier = Modifier.testTag("delete-account-send"),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun RequestSent(ticket: SupportTicket, onOpen: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(top = Spacing.xl).testTag("delete-account-sent"),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        Icon(Icons.Filled.MarkEmailRead, null, Modifier.size(56.dp), tint = Brand.success)
        Text("Deletion requested", style = AppFont.bold(20), color = Brand.ink)
        Text(
            "Your office has request ${ticket.reference} and will delete your account. " +
                "${ticket.status.explanation} You can follow it in Support.",
            style = AppFont.regular(14),
            color = Brand.muted,
            textAlign = TextAlign.Center,
        )
        SecondaryButton("Open the request", onOpen, Modifier.padding(top = Spacing.s))
    }
}

/** Support tickets are not available for this company: send the request by email instead. */
@Composable
private fun NoSupport(context: Context) {
    val email = AppConfig.supportEmail
    Text(
        if (email != null) {
            "Your office manages driver accounts. Email them to delete yours, and include the email you sign in with."
        } else {
            "Your office manages driver accounts. Ask your dispatcher to delete yours."
        },
        style = AppFont.regular(15),
        color = Brand.ink,
    )
    if (email != null) {
        PrimaryButton("Email $email", { emailSupport(context, email, AccountDeletion.SUBJECT) })
    }
}

/** Opens the mail app with [subject]; nothing happens when no mail app is installed. */
internal fun emailSupport(context: Context, email: String, subject: String) {
    val uri = Uri.parse("mailto:$email?subject=" + Uri.encode(subject))
    try {
        context.startActivity(Intent(Intent.ACTION_SENDTO, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        // No mail app: the address is on screen.
    }
}
