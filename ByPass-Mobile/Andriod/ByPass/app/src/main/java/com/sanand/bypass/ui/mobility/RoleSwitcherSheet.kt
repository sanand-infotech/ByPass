package com.sanand.bypass.ui.mobility

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Business
import androidx.compose.material.icons.outlined.DirectionsCar
import androidx.compose.material.icons.outlined.Hail
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import com.sanand.bypass.ByPassApp
import com.sanand.bypass.data.api.PortalApiException
import com.sanand.bypass.data.mobility.AppMode
import com.sanand.bypass.data.mobility.MobilityMe
import com.sanand.bypass.data.mobility.MobilityRole
import com.sanand.bypass.ui.account.ErrorText
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

internal val AppMode.icon: ImageVector
    get() = when (this) {
        AppMode.Organization -> Icons.Outlined.Business
        AppMode.Passenger -> Icons.Outlined.Hail
        AppMode.Pilot -> Icons.Outlined.DirectionsCar
    }

/**
 * Role switcher: every mode this login has, plus "Add Pilot" / "Add Passenger" for the ones it doesn't.
 * [leaveBlockedReason] stops switching away from the current mode (an office driver on shift).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RoleSwitcherSheet(
    me: MobilityMe,
    current: AppMode,
    onDismiss: () -> Unit,
    leaveBlockedReason: String? = null,
) {
    val auth = ByPassApp.instance.auth
    val scope = rememberCoroutineScope()
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var confirmAdd by remember { mutableStateOf<MobilityRole?>(null) }

    fun switchTo(mode: AppMode) {
        if (mode == current || busy) return
        if (leaveBlockedReason != null) return
        busy = true
        scope.launch {
            state.hide()
            auth.switchMode(mode)
            onDismiss()
        }
    }

    fun add(role: MobilityRole) {
        busy = true
        error = null
        scope.launch {
            try {
                auth.addRole(role)
                onDismiss()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (!auth.handleAuthFailure(e)) {
                    error = (e as? PortalApiException)?.message ?: "We couldn't add this role. Please try again."
                }
            } finally {
                busy = false
            }
        }
    }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = state, containerColor = Brand.canvas) {
        Column(
            Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = Spacing.xl).padding(bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.m),
        ) {
            Text("Switch role", style = AppFont.bold(22), color = Brand.ink, modifier = Modifier.semantics { heading() })
            if (leaveBlockedReason != null) {
                Text(leaveBlockedReason, style = AppFont.regular(14), color = Brand.warning, modifier = Modifier.testTag("switch-blocked"))
            }
            me.modes.forEach { mode ->
                ChoiceCard(
                    title = mode.title,
                    subtitle = roleStatusText(me, mode) ?: mode.subtitle,
                    selected = mode == current,
                    onClick = { switchTo(mode) },
                    icon = mode.icon,
                    enabled = !busy,
                    modifier = Modifier.testTag("switch-${mode.key}"),
                )
            }
            if (me.addableRoles.isNotEmpty()) {
                Text("Add a role", style = AppFont.medium(13), color = Brand.slate, modifier = Modifier.padding(top = Spacing.s, start = Spacing.xs))
                me.addableRoles.forEach { role ->
                    ChoiceCard(
                        title = "Become a ${role.mode.title.lowercase()}",
                        subtitle = role.mode.subtitle,
                        selected = false,
                        onClick = { confirmAdd = role },
                        icon = role.mode.icon,
                        enabled = !busy && leaveBlockedReason == null,
                        modifier = Modifier.testTag("add-${role.key}"),
                    )
                }
            }
            ErrorText(error, Modifier.testTag("switch-error"))
        }
    }

    confirmAdd?.let { role ->
        AlertDialog(
            onDismissRequest = { confirmAdd = null },
            title = { Text("Become a ${role.mode.title.lowercase()}?", style = AppFont.semibold(17)) },
            text = {
                Text(
                    when (role) {
                        MobilityRole.Passenger -> "You can book rides and send parcels with this same account."
                        MobilityRole.Pilot -> "You'll add your driving licence, vehicle and documents next. ByPass checks them before you can take trips."
                    },
                    style = AppFont.regular(14),
                )
            },
            confirmButton = {
                TextButton(onClick = { confirmAdd = null; add(role) }, modifier = Modifier.testTag("add-role-confirm")) {
                    Text("Add", style = AppFont.semibold(15), color = Brand.info)
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmAdd = null }) { Text("Cancel", style = AppFont.semibold(15), color = Brand.ink) }
            },
            containerColor = Brand.surface,
        )
    }
}
