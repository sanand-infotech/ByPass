package com.urbroute.captain.ui.account

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.urbroute.captain.CaptainApp
import com.urbroute.captain.data.AuthRepository.Phase
import com.urbroute.captain.data.model.DbUser
import com.urbroute.captain.data.model.DbVehicle
import com.urbroute.captain.ui.components.CaptainTopBar
import com.urbroute.captain.ui.components.Hairline
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.launch

/**
 * How a document / setup screen is shown:
 * - [Screen]: pushed on the main navigation stack (back arrow, handles the status bar itself).
 * - [Sheet]: inside a modal sheet (iOS `.sheet`), with a "Close" button.
 * - [Gate]: the first-login launch gate, inside a Scaffold, no close button and no navigator.
 */
internal enum class Presentation { Screen, Sheet, Gate }

/** Mandatory-item skip warning, shared by every setup step. */
internal const val SKIP_WARNING =
    "You will not be able to start an assigned trip until all mandatory information is uploaded. You can add this later from Account."

/** The signed-in driver from the auth phase, without needing MainGraph's LocalUser. */
@Composable
internal fun rememberAuthUser(): DbUser? {
    val phase by CaptainApp.instance.auth.phase.collectAsState()
    return (phase as? Phase.Driver)?.user
}

internal fun initials(name: String?): String =
    (name ?: "D").split(" ").filter { it.isNotEmpty() }.take(2).mapNotNull { it.firstOrNull()?.toString() }
        .joinToString("").uppercase().ifEmpty { "D" }

internal fun vehicleDescription(vehicle: DbVehicle): String =
    listOfNotNull(vehicle.make, vehicle.model).filter { it.isNotEmpty() }.joinToString(" ").ifEmpty { "Model not on file" }

/** Top bar for the given presentation. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PresentationTopBar(title: String, presentation: Presentation, onClose: () -> Unit) {
    when (presentation) {
        Presentation.Screen -> CaptainTopBar(title, onBack = onClose)
        Presentation.Sheet, Presentation.Gate -> CenterAlignedTopAppBar(
            title = { Text(title, style = AppFont.semibold(17), color = Brand.ink) },
            navigationIcon = {
                if (presentation == Presentation.Sheet) {
                    TextButton(onClick = onClose, modifier = Modifier.testTag("sheet-close")) {
                        Text("Close", style = AppFont.regular(16), color = Brand.info)
                    }
                }
            },
            windowInsets = WindowInsets(0),
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Brand.canvas),
        )
    }
}

/** Gate wrapper: no tab scaffold exists there, so the Scaffold supplies status and navigation bar padding. */
@Composable
internal fun GateScaffold(content: @Composable () -> Unit) {
    Scaffold(containerColor = Brand.canvas) { inner ->
        Box(Modifier.fillMaxSize().padding(inner).consumeWindowInsets(inner).imePadding()) { content() }
    }
}

/** Full-height modal sheet (iOS `.sheet`). [content] receives a close action that animates the sheet away. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AccountSheet(onDismiss: () -> Unit, content: @Composable (close: () -> Unit) -> Unit) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val close: () -> Unit = {
        scope.launch { state.hide() }.invokeOnCompletion { onDismiss() }
    }
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = state,
        containerColor = Brand.canvas,
        dragHandle = null,
    ) {
        Box(Modifier.fillMaxWidth().padding(top = Spacing.s)) { content(close) }
    }
}

/** iOS inset-grouped List section: optional header, rounded surface, optional footer. */
@Composable
internal fun GroupSection(
    header: String? = null,
    footer: String? = null,
    modifier: Modifier = Modifier,
    footerContent: (@Composable ColumnScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(modifier.fillMaxWidth().padding(horizontal = Spacing.l)) {
        if (header != null) {
            Text(
                header.uppercase(),
                style = AppFont.regular(13),
                color = Brand.muted,
                modifier = Modifier.padding(start = Spacing.l, bottom = 6.dp),
            )
        }
        Column(
            Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(Radius.control)),
            content = content,
        )
        if (footer != null || footerContent != null) {
            Column(
                Modifier.padding(start = Spacing.l, end = Spacing.l, top = 6.dp),
                verticalArrangement = Arrangement.spacedBy(Spacing.xs),
            ) {
                if (footer != null) Text(footer, style = AppFont.regular(13), color = Brand.muted)
                footerContent?.invoke(this)
            }
        }
    }
}

/** Divider between rows of a [GroupSection], inset like iOS. */
@Composable
internal fun RowDivider(inset: Boolean = true) {
    Hairline(if (inset) Modifier.padding(start = Spacing.l) else Modifier)
}

/** One tappable row of a grouped list. */
@Composable
internal fun ListRow(
    onClick: (() -> Unit)?,
    modifier: Modifier = Modifier,
    chevron: Boolean = onClick != null,
    content: @Composable RowScope.() -> Unit,
) {
    Row(
        modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = 48.dp)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = Spacing.l, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        content()
        if (chevron) {
            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, Modifier.size(20.dp), tint = Brand.muted)
        }
    }
}

/** Icon + title row (iOS `Label`). */
@Composable
internal fun IconRow(icon: ImageVector, title: String, onClick: () -> Unit, modifier: Modifier = Modifier, chevron: Boolean = true) {
    ListRow(onClick, modifier, chevron = chevron) {
        Icon(icon, null, Modifier.size(22.dp), tint = Brand.muted)
        Text(title, style = AppFont.regular(16), color = Brand.ink, modifier = Modifier.weight(1f))
    }
}

/** Title on the left, value on the right (iOS `LabeledContent`). */
@Composable
internal fun LabeledRow(title: String, trailing: @Composable () -> Unit) {
    ListRow(onClick = null) {
        Text(title, style = AppFont.regular(15), color = Brand.ink, modifier = Modifier.weight(1f))
        trailing()
    }
}

/** LabeledContent with a text value, "Not on file" when empty. */
@Composable
internal fun FieldRow(title: String, value: String?) {
    val present = !value.isNullOrEmpty()
    LabeledRow(title) {
        Text(value?.takeIf { it.isNotEmpty() } ?: "Not on file", style = AppFont.regular(15), color = if (present) Brand.ink else Brand.muted)
    }
}

/** Borderless text field for a grouped form row (iOS `TextField` / `SecureField` in a Form). */
@Composable
internal fun FormField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    password: Boolean = false,
    capitalization: KeyboardCapitalization = KeyboardCapitalization.Sentences,
    singleLine: Boolean = true,
    minLines: Int = 1,
    maxLines: Int = if (singleLine) 1 else Int.MAX_VALUE,
    enabled: Boolean = true,
) {
    TextField(
        value = value,
        onValueChange = onValueChange,
        placeholder = { Text(placeholder, style = AppFont.regular(16), color = Brand.muted) },
        textStyle = AppFont.regular(16).copy(color = Brand.ink),
        singleLine = singleLine,
        minLines = minLines,
        maxLines = maxLines,
        enabled = enabled,
        visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(
            capitalization = if (password) KeyboardCapitalization.None else capitalization,
            keyboardType = if (password) KeyboardType.Password else KeyboardType.Text,
            autoCorrectEnabled = !password && capitalization != KeyboardCapitalization.Characters,
        ),
        colors = TextFieldDefaults.colors(
            focusedContainerColor = Color.Transparent,
            unfocusedContainerColor = Color.Transparent,
            disabledContainerColor = Color.Transparent,
            focusedIndicatorColor = Color.Transparent,
            unfocusedIndicatorColor = Color.Transparent,
            disabledIndicatorColor = Color.Transparent,
            cursorColor = Brand.yellow,
            disabledTextColor = Brand.muted,
        ),
        modifier = modifier.fillMaxWidth(),
    )
}

/** Centered text action row inside a grouped section (iOS Form button). */
@Composable
internal fun SectionButtonRow(
    text: String,
    onClick: () -> Unit,
    enabled: Boolean = true,
    busy: Boolean = false,
    color: Color = Brand.info,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = 48.dp)
            .clickable(enabled = enabled && !busy, onClick = onClick)
            .padding(horizontal = Spacing.l, vertical = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (busy) {
            androidx.compose.material3.CircularProgressIndicator(Modifier.size(20.dp), color = Brand.muted, strokeWidth = 2.dp)
        } else {
            Text(text, style = AppFont.semibold(16), color = if (enabled) color else Brand.muted.copy(alpha = 0.6f))
        }
    }
}

/** "Skip for now?" confirmation, same wording as iOS. */
@Composable
internal fun SkipWarningDialog(title: String, message: String, onDismiss: () -> Unit, onSkip: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title, style = AppFont.semibold(17)) },
        text = { Text(message, style = AppFont.regular(14)) },
        confirmButton = {
            TextButton(onClick = { onDismiss(); onSkip() }, modifier = Modifier.testTag("skip-confirm")) {
                Text("Skip for now", style = AppFont.semibold(15), color = Brand.info)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Go back", style = AppFont.semibold(15), color = Brand.ink) }
        },
        containerColor = Brand.surface,
    )
}

/** Muted text "Skip for now" button under the primary action. */
@Composable
internal fun SkipButton(onClick: () -> Unit, modifier: Modifier = Modifier) {
    TextButton(onClick = onClick, modifier = modifier.fillMaxWidth().testTag("skip-for-now")) {
        Text("Skip for now", style = AppFont.semibold(15), color = Brand.muted)
    }
}

@Composable
internal fun ErrorText(message: String?, modifier: Modifier = Modifier) {
    if (message != null) Text(message, style = AppFont.medium(13), color = Brand.danger, modifier = modifier)
}

@Composable
internal fun VSpace(height: androidx.compose.ui.unit.Dp) = Spacer(Modifier.size(height))
