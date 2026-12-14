package com.urbroute.captain.ui.account

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import com.urbroute.captain.ui.components.CaptainTopBar
import com.urbroute.captain.ui.nav.LocalNavigator
import com.urbroute.captain.ui.state.DriverSession
import com.urbroute.captain.ui.state.WrongCurrentPassword
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Port of iOS ChangePasswordView. Same rule as the Flutter app: 6 to 18 characters. */
@Composable
fun ChangePasswordScreen() {
    val navigator = LocalNavigator.current
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()

    var current by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    val lengthValid = newPassword.length in 6..18
    val matches = confirm.isNotEmpty() && newPassword == confirm
    val canSave = current.isNotEmpty() && lengthValid && matches && !saving

    fun save() {
        saving = true
        error = null
        scope.launch {
            try {
                DriverSession.changePassword(current.trim(), newPassword.trim())
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                navigator.back()
            } catch (e: CancellationException) {
                throw e
            } catch (e: WrongCurrentPassword) {
                haptics.performHapticFeedback(HapticFeedbackType.Reject)
                error = "Your current password is incorrect."
            } catch (e: Exception) {
                haptics.performHapticFeedback(HapticFeedbackType.Reject)
                error = "Could not update your password. Please try again."
            } finally {
                saving = false
            }
        }
    }

    Column(Modifier.fillMaxSize().background(Brand.canvas)) {
        CaptainTopBar("Change password", onBack = { navigator.back() })
        Column(
            Modifier
                .fillMaxSize()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .navigationBarsPadding()
                .padding(top = Spacing.s, bottom = Spacing.xl),
            verticalArrangement = Arrangement.spacedBy(Spacing.xl),
        ) {
            GroupSection("Current password") {
                FormField(current, { current = it }, "Current password", Modifier.testTag("password-current"), password = true)
            }
            GroupSection(
                "New password",
                footer = "6 to 18 characters.",
                footerContent = {
                    if (newPassword.isNotEmpty() && !lengthValid) {
                        Text("Password must be 6 to 18 characters.", style = AppFont.regular(13), color = Brand.danger)
                    }
                    if (confirm.isNotEmpty() && !matches) {
                        Text("Passwords do not match.", style = AppFont.regular(13), color = Brand.danger)
                    }
                    error?.let { Text(it, style = AppFont.regular(13), color = Brand.danger) }
                },
            ) {
                FormField(newPassword, { newPassword = it }, "New password", Modifier.testTag("password-new"), password = true)
                RowDivider()
                FormField(confirm, { confirm = it }, "Retype new password", Modifier.testTag("password-confirm"), password = true)
            }
            GroupSection {
                SectionButtonRow(
                    "Update password",
                    onClick = ::save,
                    enabled = canSave,
                    busy = saving,
                    modifier = Modifier.testTag("password-save"),
                )
            }
        }
    }
}
