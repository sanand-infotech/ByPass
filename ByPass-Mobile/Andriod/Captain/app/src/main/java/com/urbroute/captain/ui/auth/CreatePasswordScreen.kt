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
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.urbroute.captain.CaptainApp
import com.urbroute.captain.data.FirstPassword
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Mandatory on the first sign-in of an account the office created: the driver signed in with the
 * emailed temporary password and must choose their own before reaching the app. The only way out
 * is signing out. Passwords live in memory only (not rememberSaveable), so they never reach saved state.
 */
@Composable
fun CreatePasswordScreen(user: DbUser) {
    val auth = CaptainApp.instance.auth
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current

    var password by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var show by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    // Back must not skip the step: it does nothing here.
    BackHandler {}

    fun save() {
        if (busy) return
        FirstPassword.problem(password, confirm)?.let { error = it; return }
        focus.clearFocus()
        busy = true
        error = null
        scope.launch {
            try {
                auth.createOwnPassword(password)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = FirstPassword.saveErrorMessage(e)
            } finally {
                busy = false
            }
        }
    }

    val colors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = Brand.yellow, unfocusedBorderColor = Brand.border,
        focusedContainerColor = Brand.surface, unfocusedContainerColor = Brand.surface, cursorColor = Brand.ink,
        focusedLabelColor = Brand.ink, unfocusedLabelColor = Brand.muted,
    )
    val toggle = @Composable {
        IconButton(onClick = { show = !show }) {
            Icon(
                if (show) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                if (show) "Hide password" else "Show password", tint = Brand.muted,
            )
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(Brand.canvas)
            .systemBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = Spacing.xl, vertical = Spacing.xl)
            .testTag("create-password"),
        verticalArrangement = Arrangement.spacedBy(Spacing.l),
    ) {
        Icon(Icons.Filled.Lock, null, Modifier.size(40.dp), tint = Brand.yellow)
        Text("Create your password", style = AppFont.bold(24), color = Brand.ink)
        Text(
            "Welcome${user.name?.let { ", ${it.substringBefore(' ')}" } ?: ""}! You signed in with a temporary password. " +
                "Choose your own to continue — you'll use it from now on.",
            style = AppFont.regular(15), color = Brand.muted,
        )
        OutlinedTextField(
            value = password, onValueChange = { password = it; error = null },
            label = { Text("New password") }, singleLine = true, enabled = !busy,
            visualTransformation = if (show) VisualTransformation.None else PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Next, autoCorrectEnabled = false),
            trailingIcon = toggle,
            shape = RoundedCornerShape(Radius.control), colors = colors,
            modifier = Modifier.fillMaxWidth().testTag("create-password-new"),
        )
        Column(verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
            FirstPassword.rules(password).forEach { rule ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                    Icon(
                        if (rule.met) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked, null,
                        Modifier.size(18.dp), tint = if (rule.met) Brand.success else Brand.muted,
                    )
                    Text(rule.label, style = AppFont.regular(14), color = if (rule.met) Brand.ink else Brand.muted)
                }
            }
        }
        OutlinedTextField(
            value = confirm, onValueChange = { confirm = it; error = null },
            label = { Text("Confirm new password") }, singleLine = true, enabled = !busy,
            visualTransformation = if (show) VisualTransformation.None else PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done, autoCorrectEnabled = false),
            keyboardActions = KeyboardActions(onDone = { save() }),
            isError = confirm.isNotEmpty() && confirm != password,
            shape = RoundedCornerShape(Radius.control), colors = colors,
            modifier = Modifier.fillMaxWidth().testTag("create-password-confirm"),
        )
        if (confirm.isNotEmpty() && confirm != password) {
            Text("The passwords don't match.", style = AppFont.regular(13), color = Brand.danger)
        }
        error?.let { Text(it, style = AppFont.regular(13), color = Brand.danger, modifier = Modifier.testTag("create-password-error")) }
        PrimaryButton(
            "Save and continue", ::save,
            enabled = FirstPassword.problem(password, confirm) == null, busy = busy,
            modifier = Modifier.testTag("create-password-save"),
        )
        TextButton(
            onClick = { scope.launch { auth.signOut() } }, enabled = !busy,
            modifier = Modifier.align(Alignment.CenterHorizontally).testTag("create-password-signout"),
        ) {
            Text("Sign out", style = AppFont.medium(14), color = Brand.slate)
        }
    }
}
