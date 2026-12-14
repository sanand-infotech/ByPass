package com.urbroute.captain.ui.auth

import androidx.compose.foundation.Image
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.urbroute.captain.CaptainApp
import com.urbroute.captain.R
import com.urbroute.captain.core.AppConfig
import com.urbroute.captain.data.SocialSignIn
import com.urbroute.captain.ui.components.Hairline
import com.urbroute.captain.ui.components.PrimaryButton
import com.urbroute.captain.ui.components.appear
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.launch

/** Shown while the saved session is restored (after the system splash). */
@Composable
fun SplashScreen() {
    Box(Modifier.fillMaxSize().background(Brand.canvas), contentAlignment = Alignment.Center) {
        Image(
            painterResource(R.drawable.splash_logo), "Urban Captain",
            Modifier.size(180.dp).appear(),
        )
    }
}

/**
 * Sign-in. Layout, top to bottom: brand header, greeting, the form card (email, password with "Forgot
 * password?" beside its label, inline error, Sign in), optional Google / Apple, the demo entry, and a footer
 * with how accounts are created and the legal links. Same structure as the iOS LoginView.
 */
@Composable
fun LoginScreen(message: String?) {
    val auth = CaptainApp.instance.auth
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var signingIn by remember { mutableStateOf(false) }
    var resetting by rememberSaveable { mutableStateOf(false) }
    val socialBusy by auth.socialBusy.collectAsState()
    val context = LocalContext.current
    val uriHandler = LocalUriHandler.current
    val googleEnabled = AppConfig.googleWebClientId != null
    val appleEnabled = AppConfig.appleSignInEnabled
    val busy = signingIn || socialBusy != null

    if (resetting) {
        PasswordResetScreen(initialEmail = email, onClose = { resetting = false })
        return
    }

    fun signIn() {
        if (busy || email.isBlank() || password.isBlank()) return
        focus.clearFocus()
        signingIn = true
        scope.launch {
            auth.signIn(email.trim(), password)
            signingIn = false
        }
    }

    Box(Modifier.fillMaxSize().background(Brand.canvas)) {
        // Soft brand glow behind the header.
        Box(
            Modifier
                .fillMaxWidth()
                .height(340.dp)
                .background(
                    Brush.verticalGradient(
                        listOf(Brand.yellow.copy(alpha = if (Brand.isDark) 0.18f else 0.28f), Color.Transparent)
                    )
                )
        )
        Column(
            Modifier
                .fillMaxSize()
                .systemBarsPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Spacing.xl),
        ) {
            // Brand
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Spacing.m),
                modifier = Modifier.padding(top = 40.dp).appear(),
            ) {
                Box(
                    Modifier
                        .size(52.dp)
                        .shadow(8.dp, RoundedCornerShape(16.dp), spotColor = Brand.yellow.copy(alpha = 0.5f))
                        .clip(RoundedCornerShape(16.dp))
                        .background(Color.White),
                    contentAlignment = Alignment.Center,
                ) {
                    Image(painterResource(R.drawable.app_mark), null, Modifier.size(52.dp), contentScale = ContentScale.Crop)
                }
                Column {
                    Text("Urban Route", style = AppFont.semibold(16), color = Brand.ink)
                    Text("Captain · Driver app", style = AppFont.regular(13), color = Brand.muted)
                }
            }

            // Greeting
            Text(
                "Welcome back",
                style = AppFont.bold(30),
                color = Brand.ink,
                modifier = Modifier.padding(top = 36.dp).appear(60).semantics { heading() },
            )
            Text(
                "Sign in with the account your office set up to start your shift.",
                style = AppFont.regular(15),
                color = Brand.muted,
                modifier = Modifier.padding(top = Spacing.xs).appear(90),
            )

            // Form
            Column(
                Modifier
                    .padding(top = Spacing.xl)
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(20.dp))
                    .background(Brand.surface)
                    .border(1.dp, Brand.border, RoundedCornerShape(20.dp))
                    .padding(Spacing.l + Spacing.xs)
                    .appear(120),
                verticalArrangement = Arrangement.spacedBy(Spacing.s),
            ) {
                FieldLabel("Email")
                LoginField(
                    value = email, onValueChange = { email = it },
                    placeholder = "name@company.com",
                    leading = Icons.Outlined.Email,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next, autoCorrectEnabled = false),
                    modifier = Modifier.testTag("email"),
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth().padding(top = Spacing.s),
                ) {
                    FieldLabel("Password", Modifier.weight(1f))
                    Text(
                        "Forgot password?",
                        style = AppFont.medium(13),
                        color = if (Brand.isDark) Brand.yellow else Brand.info,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable(enabled = !busy, role = Role.Button) { focus.clearFocus(); resetting = true }
                            .padding(horizontal = Spacing.xs, vertical = Spacing.xs)
                            .testTag("forgot-password"),
                    )
                }
                LoginField(
                    value = password, onValueChange = { password = it },
                    placeholder = "Your password",
                    leading = Icons.Outlined.Lock,
                    visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go),
                    keyboardActions = KeyboardActions(onGo = { signIn() }),
                    trailing = {
                        IconButton(onClick = { showPassword = !showPassword }) {
                            Icon(
                                if (showPassword) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                                if (showPassword) "Hide password" else "Show password",
                                tint = Brand.muted,
                            )
                        }
                    },
                    modifier = Modifier.testTag("password"),
                )
                if (message != null) ErrorBanner(message)
                PrimaryButton(
                    "Sign in", ::signIn,
                    enabled = email.isNotBlank() && password.isNotBlank() && socialBusy == null,
                    busy = signingIn,
                    modifier = Modifier.padding(top = Spacing.m),
                )
            }

            // Google / Apple: shown only when configured; the account must use the email the office registered.
            if (googleEnabled || appleEnabled) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(Spacing.m),
                    modifier = Modifier.padding(top = Spacing.xl),
                ) {
                    Hairline(Modifier.weight(1f))
                    Text("or continue with", style = AppFont.regular(13), color = Brand.muted)
                    Hairline(Modifier.weight(1f))
                }
                Row(
                    horizontalArrangement = Arrangement.spacedBy(Spacing.m),
                    modifier = Modifier.padding(top = Spacing.l).fillMaxWidth(),
                ) {
                    if (googleEnabled) {
                        SocialButton(
                            text = if (socialBusy == SocialSignIn.Provider.Google) "Opening…" else "Google",
                            onClick = { focus.clearFocus(); scope.launch { auth.signInWithGoogle(context) } },
                            enabled = !busy,
                            icon = { Image(painterResource(R.drawable.ic_google_g), null, Modifier.size(20.dp)) },
                            modifier = Modifier.weight(1f).testTag("sign-in-google"),
                        )
                    }
                    if (appleEnabled) {
                        SocialButton(
                            text = if (socialBusy == SocialSignIn.Provider.Apple) "Opening…" else "Apple",
                            onClick = { focus.clearFocus(); scope.launch { auth.signInWithApple() } },
                            enabled = !busy,
                            // Apple's button is black on light backgrounds and white on dark ones.
                            container = if (Brand.isDark) Color.White else Color.Black,
                            content = if (Brand.isDark) Color.Black else Color.White,
                            modifier = Modifier.weight(1f).testTag("sign-in-apple"),
                        )
                    }
                }
                Text(
                    when {
                        googleEnabled && appleEnabled -> "Use the Google or Apple account with the email your office registered."
                        googleEnabled -> "Use the Google account with the email your office registered."
                        else -> "Use the Apple account with the email your office registered."
                    },
                    style = AppFont.regular(12),
                    color = Brand.muted,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(top = Spacing.s),
                )
            }

            // Demo
            if (AppConfig.demoModeEnabled) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(Spacing.m),
                    modifier = Modifier
                        .padding(top = Spacing.xl)
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(Brand.surface)
                        .border(1.dp, Brand.border, RoundedCornerShape(16.dp))
                        .clickable(enabled = !busy, role = Role.Button) { focus.clearFocus(); auth.startDemo() }
                        .padding(Spacing.l)
                        .testTag("explore-demo"),
                ) {
                    Box(
                        Modifier.size(40.dp).clip(CircleShape).background(Brand.yellow.copy(alpha = 0.18f)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(Icons.Filled.PlayArrow, null, tint = Brand.ink, modifier = Modifier.size(22.dp))
                    }
                    Column(Modifier.weight(1f)) {
                        Text("Explore the demo", style = AppFont.semibold(15), color = Brand.ink)
                        Text("Sample driver and trips. Nothing is sent.", style = AppFont.regular(13), color = Brand.muted)
                    }
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = Brand.muted)
                }
            }

            Spacer(Modifier.weight(1f).heightIn(min = Spacing.xl))

            // Footer
            Text(
                "New driver? Your office creates your account and sends you the sign-in email.",
                style = AppFont.regular(13),
                color = Brand.muted,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(top = Spacing.xl),
            )
            Row(
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.fillMaxWidth().padding(top = Spacing.s, bottom = Spacing.l),
            ) {
                FooterLink("Privacy", Modifier.testTag("login-privacy")) { runCatching { uriHandler.openUri(AppConfig.privacyUrl) } }
                Text("·", style = AppFont.regular(13), color = Brand.muted)
                FooterLink("Terms", Modifier.testTag("login-terms")) { runCatching { uriHandler.openUri(AppConfig.termsUrl) } }
                Text("·", style = AppFont.regular(13), color = Brand.muted)
                FooterLink("Help", Modifier.testTag("login-help")) { runCatching { uriHandler.openUri("https://urbroute.com") } }
            }
        }
    }
}

@Composable
private fun FieldLabel(text: String, modifier: Modifier = Modifier) {
    Text(text, style = AppFont.medium(13), color = Brand.slate, modifier = modifier)
}

/** Filled field: canvas fill, no border until focused, then a 1.5 dp brand border. */
@Composable
private fun LoginField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    leading: ImageVector,
    modifier: Modifier = Modifier,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    trailing: (@Composable () -> Unit)? = null,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        singleLine = true,
        placeholder = { Text(placeholder, style = AppFont.regular(15), color = Brand.muted.copy(alpha = 0.7f)) },
        leadingIcon = { Icon(leading, null, tint = Brand.muted, modifier = Modifier.size(20.dp)) },
        trailingIcon = trailing,
        textStyle = AppFont.regular(15).copy(color = Brand.ink),
        visualTransformation = visualTransformation,
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        shape = RoundedCornerShape(Radius.control),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = Brand.yellow,
            unfocusedBorderColor = Color.Transparent,
            focusedContainerColor = Brand.canvas,
            unfocusedContainerColor = Brand.canvas,
            cursorColor = Brand.ink,
        ),
        modifier = modifier.fillMaxWidth(),
    )
}

@Composable
private fun ErrorBanner(text: String) {
    Row(
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(Spacing.s),
        modifier = Modifier
            .padding(top = Spacing.s)
            .fillMaxWidth()
            .clip(RoundedCornerShape(Radius.control))
            .background(Brand.danger.copy(alpha = 0.10f))
            .padding(Spacing.m)
            .semantics { liveRegion = LiveRegionMode.Polite },
    ) {
        Icon(Icons.Outlined.ErrorOutline, null, tint = Brand.danger, modifier = Modifier.size(18.dp))
        Text(text, style = AppFont.regular(13), color = Brand.danger)
    }
}

@Composable
private fun SocialButton(
    text: String,
    onClick: () -> Unit,
    enabled: Boolean,
    modifier: Modifier = Modifier,
    container: Color = Brand.surface,
    content: Color = Brand.ink,
    icon: (@Composable () -> Unit)? = null,
) {
    androidx.compose.material3.OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        shape = RoundedCornerShape(Radius.control),
        border = BorderStroke(1.dp, if (container == Brand.surface) Brand.border else container),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = container, contentColor = content,
            disabledContainerColor = container.copy(alpha = 0.5f), disabledContentColor = content.copy(alpha = 0.6f),
        ),
        modifier = modifier.defaultMinSize(minHeight = 52.dp),
    ) {
        if (icon != null) {
            icon()
            Spacer(Modifier.size(Spacing.s))
        }
        Text(text, style = AppFont.semibold(15))
    }
}

@Composable
private fun FooterLink(text: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    TextButton(onClick = onClick, modifier = modifier) {
        Text(text, style = AppFont.regular(13), color = Brand.muted)
    }
}

/** Shown when the account cannot use the app. The action signs out, or retries startup. */
@Composable
fun BlockedScreen(title: String, message: String, action: String?, retry: Boolean = false) {
    val auth = CaptainApp.instance.auth
    val scope = rememberCoroutineScope()
    Column(
        Modifier.fillMaxSize().background(Brand.canvas).systemBarsPadding().padding(Spacing.xl),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Spacing.l, Alignment.CenterVertically),
    ) {
        Text(title, style = AppFont.semibold(20), color = Brand.ink, textAlign = TextAlign.Center)
        Text(message, style = AppFont.regular(15), color = Brand.muted, textAlign = TextAlign.Center)
        if (action != null) {
            PrimaryButton(action, {
                scope.launch { if (retry) auth.retryStartup() else auth.signOut() }
            })
        }
    }
}
