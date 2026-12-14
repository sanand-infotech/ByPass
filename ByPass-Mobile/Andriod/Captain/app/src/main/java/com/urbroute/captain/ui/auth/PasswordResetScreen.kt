package com.urbroute.captain.ui.auth

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.urbroute.captain.CaptainApp
import com.urbroute.captain.data.PasswordReset
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private enum class ResetStep { Email, Code, Password, Done }

/**
 * Forgot password, like the portal: email → code from the email → new password. A code is sent only when
 * the email belongs to an active driver (the portal checks before Supabase sends it). [onClose] returns to sign-in.
 */
@Composable
fun PasswordResetScreen(initialEmail: String, onClose: () -> Unit) {
    val auth = CaptainApp.instance.auth
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current

    var step by rememberSaveable { mutableStateOf(ResetStep.Email) }
    var email by rememberSaveable { mutableStateOf(initialEmail.trim()) }
    var code by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var confirm by rememberSaveable { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var resendIn by remember { mutableIntStateOf(0) }

    LaunchedEffect(resendIn) {
        if (resendIn > 0) {
            delay(1000)
            resendIn -= 1
        }
    }

    /** Leaving before the new password is saved: a verified code left a recovery session, so drop it. */
    fun leave() {
        if (busy) return
        if (step == ResetStep.Password) scope.launch { auth.abandonPasswordReset() }
        onClose()
    }
    BackHandler { leave() }

    fun launchStep(action: suspend () -> Unit) {
        if (busy) return
        focus.clearFocus()
        busy = true
        error = null
        notice = null
        scope.launch {
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } finally {
                busy = false
            }
        }
    }

    fun sendCode(resend: Boolean) = launchStep {
        try {
            auth.sendPasswordResetCode(email)
            email = PasswordReset.normalizeEmail(email)
            resendIn = PasswordReset.RESEND_AFTER_SECONDS
            if (resend) {
                notice = "A new code is on its way."
            } else {
                step = ResetStep.Code
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = PasswordReset.sendErrorMessage(e)
        }
    }

    fun verify() = launchStep {
        try {
            auth.verifyPasswordResetCode(email, code)
            step = ResetStep.Password
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = PasswordReset.verifyErrorMessage(e)
        }
    }

    fun save() {
        PasswordReset.passwordProblem(password, confirm)?.let {
            error = it
            return
        }
        launchStep {
            try {
                auth.setNewPassword(password)
                password = ""
                confirm = ""
                step = ResetStep.Done
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = PasswordReset.updateErrorMessage(e)
            }
        }
    }

    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = Brand.yellow, unfocusedBorderColor = Brand.border,
        focusedContainerColor = Brand.surface, unfocusedContainerColor = Brand.surface, cursorColor = Brand.ink,
        focusedLabelColor = Brand.ink, unfocusedLabelColor = Brand.muted,
    )

    Column(
        Modifier
            .fillMaxSize()
            .background(Brand.canvas)
            .systemBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = Spacing.xl, vertical = Spacing.l),
        verticalArrangement = Arrangement.spacedBy(Spacing.l),
    ) {
        if (step != ResetStep.Done) {
            IconButton(onClick = ::leave, modifier = Modifier.testTag("reset-back")) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back to sign in", tint = Brand.ink)
            }
        }
        Text("Reset your password", style = AppFont.bold(24), color = Brand.ink)

        when (step) {
            ResetStep.Email -> {
                Text(
                    "Enter the email you sign in with. We'll email you a verification code.",
                    style = AppFont.regular(15), color = Brand.muted,
                )
                OutlinedTextField(
                    value = email, onValueChange = { email = it; error = null },
                    label = { Text("Email") }, singleLine = true, enabled = !busy,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Send, autoCorrectEnabled = false),
                    keyboardActions = KeyboardActions(onSend = { if (PasswordReset.isValidEmail(email)) sendCode(resend = false) }),
                    shape = RoundedCornerShape(Radius.control), colors = fieldColors,
                    modifier = Modifier.fillMaxWidth().testTag("reset-email"),
                )
                ErrorText(error)
                PrimaryButton(
                    "Send verification code", { sendCode(resend = false) },
                    enabled = PasswordReset.isValidEmail(email), busy = busy,
                    modifier = Modifier.testTag("reset-send"),
                )
            }

            ResetStep.Code -> {
                Text(
                    "We sent a verification code to $email. It expires in one hour.",
                    style = AppFont.regular(15), color = Brand.muted,
                )
                OutlinedTextField(
                    value = code, onValueChange = { code = PasswordReset.cleanCode(it); error = null },
                    label = { Text("Verification code") }, singleLine = true, enabled = !busy,
                    textStyle = TextStyle(fontSize = 22.sp, letterSpacing = 6.sp, textAlign = TextAlign.Center, color = Brand.ink),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { if (PasswordReset.isValidCode(code)) verify() }),
                    shape = RoundedCornerShape(Radius.control), colors = fieldColors,
                    modifier = Modifier.fillMaxWidth().testTag("reset-code"),
                )
                ErrorText(error)
                notice?.let { Text(it, style = AppFont.regular(13), color = Brand.muted) }
                PrimaryButton(
                    "Verify code", ::verify,
                    enabled = PasswordReset.isValidCode(code), busy = busy,
                    modifier = Modifier.testTag("reset-verify"),
                )
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { code = ""; error = null; notice = null; step = ResetStep.Email }, enabled = !busy) {
                        Text("Use a different email", style = AppFont.medium(14), color = Brand.slate)
                    }
                    TextButton(onClick = { sendCode(resend = true) }, enabled = !busy && resendIn == 0) {
                        Text(
                            if (resendIn > 0) "New code in ${resendIn}s" else "Send a new code",
                            style = AppFont.medium(14), color = if (resendIn > 0) Brand.muted else Brand.slate,
                        )
                    }
                }
            }

            ResetStep.Password -> {
                Text("Code verified. Choose a new password (6 to 30 characters).", style = AppFont.regular(15), color = Brand.muted)
                OutlinedTextField(
                    value = password, onValueChange = { password = it; error = null },
                    label = { Text("New password") }, singleLine = true, enabled = !busy,
                    visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Next),
                    trailingIcon = {
                        IconButton(onClick = { showPassword = !showPassword }) {
                            Icon(
                                if (showPassword) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                                if (showPassword) "Hide password" else "Show password", tint = Brand.muted,
                            )
                        }
                    },
                    shape = RoundedCornerShape(Radius.control), colors = fieldColors,
                    modifier = Modifier.fillMaxWidth().testTag("reset-password"),
                )
                OutlinedTextField(
                    value = confirm, onValueChange = { confirm = it; error = null },
                    label = { Text("Confirm new password") }, singleLine = true, enabled = !busy,
                    visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { save() }),
                    shape = RoundedCornerShape(Radius.control), colors = fieldColors,
                    modifier = Modifier.fillMaxWidth().testTag("reset-confirm"),
                )
                ErrorText(error)
                PrimaryButton(
                    "Update password", ::save,
                    enabled = password.isNotEmpty() && confirm.isNotEmpty(), busy = busy,
                    modifier = Modifier.testTag("reset-save"),
                )
            }

            ResetStep.Done -> {
                Column(
                    Modifier.fillMaxWidth().padding(top = Spacing.l),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(Spacing.m),
                ) {
                    Icon(Icons.Filled.CheckCircle, null, Modifier.size(56.dp), tint = Brand.success)
                    Text("Your password has been updated.", style = AppFont.semibold(17), color = Brand.ink, textAlign = TextAlign.Center)
                    Text("Sign in with your new password.", style = AppFont.regular(15), color = Brand.muted, textAlign = TextAlign.Center)
                }
                PrimaryButton("Back to sign in", onClose, modifier = Modifier.testTag("reset-done"))
            }
        }
    }
}

@Composable
private fun ErrorText(message: String?) {
    if (message != null) Text(message, style = AppFont.regular(13), color = Brand.danger)
}
