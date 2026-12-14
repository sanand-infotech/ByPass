package com.urbroute.captain.ui.components

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.LocationOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.urbroute.captain.data.model.TripStatus
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import com.urbroute.captain.ui.theme.color

/** Yellow full-width button (iOS PrimaryButtonStyle). Shrinks slightly while pressed; shows a spinner when busy. */
@Composable
fun PrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    busy: Boolean = false,
    destructive: Boolean = false,
    icon: ImageVector? = null,
) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val haptics = LocalHapticFeedback.current
    val container = if (destructive) Brand.danger else Brand.yellow
    val content = if (destructive) Color.White else Brand.onYellow
    Button(
        onClick = {
            haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
            onClick()
        },
        enabled = enabled && !busy,
        interactionSource = interaction,
        shape = RoundedCornerShape(Radius.control),
        colors = ButtonDefaults.buttonColors(
            containerColor = container, contentColor = content,
            disabledContainerColor = container.copy(alpha = 0.45f), disabledContentColor = content.copy(alpha = 0.7f),
        ),
        modifier = modifier.fillMaxWidth().defaultMinSize(minHeight = 52.dp).scale(if (pressed) 0.98f else 1f),
    ) {
        if (busy) {
            CircularProgressIndicator(Modifier.size(20.dp), color = content, strokeWidth = 2.dp)
        } else {
            if (icon != null) {
                Icon(icon, null, Modifier.size(20.dp))
                Spacer(Modifier.size(Spacing.s))
            }
            Text(text, style = AppFont.semibold(16))
        }
    }
}

/** Outlined secondary button with the same shape and height. */
@Composable
fun SecondaryButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, icon: ImageVector? = null, tint: Color = Brand.ink) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    androidx.compose.material3.OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        interactionSource = interaction,
        shape = RoundedCornerShape(Radius.control),
        border = BorderStroke(1.dp, Brand.border),
        colors = ButtonDefaults.outlinedButtonColors(containerColor = Brand.surface, contentColor = tint),
        modifier = modifier.fillMaxWidth().defaultMinSize(minHeight = 52.dp).scale(if (pressed) 0.98f else 1f),
    ) {
        if (icon != null) {
            Icon(icon, null, Modifier.size(20.dp))
            Spacer(Modifier.size(Spacing.s))
        }
        Text(text, style = AppFont.semibold(16))
    }
}

/** Surface card with a hairline border (iOS `.card()`). */
@Composable
fun Card(modifier: Modifier = Modifier, padding: Dp = Spacing.l, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier
            .background(Brand.surface, RoundedCornerShape(Radius.card))
            .border(1.dp, Brand.border, RoundedCornerShape(Radius.card))
            .padding(padding),
        content = content,
    )
}

/** Small capsule with the status text in the status colour. The text cross-fades when it changes. */
@Composable
fun StatusBadge(text: String, color: Color, modifier: Modifier = Modifier) {
    AnimatedContent(
        targetState = text,
        transitionSpec = { fadeIn() togetherWith fadeOut() },
        modifier = modifier
            .background(color.copy(alpha = 0.12f), CircleShape)
            .padding(horizontal = Spacing.s, vertical = Spacing.xs)
            .semantics { contentDescription = "Status: $text" },
        label = "status",
    ) { Text(it, style = AppFont.semibold(12), color = color) }
}

@Composable
fun TripStatusBadge(status: TripStatus?, modifier: Modifier = Modifier) {
    val s = status ?: return
    StatusBadge(s.title, s.color(Brand), modifier)
}

@Composable
fun SectionHeader(title: String, trailing: String? = null, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = AppFont.semibold(15), color = Brand.ink, modifier = Modifier.weight(1f))
        if (trailing != null) Text(trailing, style = AppFont.regular(13), color = Brand.muted)
    }
}

/** Icon, small caption and value (iOS InfoRow). */
@Composable
fun InfoRow(icon: ImageVector, title: String, value: String, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
        Icon(icon, null, Modifier.size(20.dp), tint = Brand.muted)
        Column(Modifier.weight(1f)) {
            Text(title, style = AppFont.regular(12), color = Brand.muted)
            Text(value, style = AppFont.medium(15), color = Brand.ink)
        }
    }
}

/**
 * Empty or error state. With [illustration] it shows the animated route scene; without, a static icon
 * (used for errors).
 */
@Composable
fun EmptyState(
    title: String,
    message: String,
    modifier: Modifier = Modifier,
    illustration: RouteIllustrationKind? = null,
    actionTitle: String? = null,
    onAction: (() -> Unit)? = null,
) {
    Column(
        modifier.fillMaxWidth().padding(Spacing.xl).appear(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        if (illustration != null) {
            RouteIllustration(illustration, Modifier.padding(bottom = Spacing.xs))
        } else {
            Icon(Icons.Filled.LocationOff, null, Modifier.size(72.dp), tint = Brand.muted)
        }
        Text(title, style = AppFont.semibold(17), color = Brand.ink, textAlign = TextAlign.Center)
        Text(message, style = AppFont.regular(14), color = Brand.muted, textAlign = TextAlign.Center)
        if (actionTitle != null && onAction != null) {
            PrimaryButton(actionTitle, onAction, Modifier.widthIn(max = 220.dp).padding(top = Spacing.s))
        }
    }
}

/** Standard top bar: centred title in Poppins, optional back arrow and actions, canvas background. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CaptainTopBar(
    title: String,
    onBack: (() -> Unit)? = null,
    actions: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit = {},
) {
    CenterAlignedTopAppBar(
        title = { Text(title, style = AppFont.semibold(17), color = Brand.ink) },
        navigationIcon = {
            if (onBack != null) {
                IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back", tint = Brand.ink) }
            }
        },
        actions = actions,
        colors = TopAppBarDefaults.topAppBarColors(containerColor = Brand.canvas),
    )
}

/** Dimmed full-screen spinner with a label, while something saves. */
@Composable
fun BusyOverlay(text: String) {
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.35f)), contentAlignment = Alignment.Center) {
        Column(
            Modifier.background(Brand.surface, RoundedCornerShape(Radius.card)).padding(Spacing.xl),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(Spacing.m),
        ) {
            CircularProgressIndicator(color = Brand.yellow)
            Text(text, style = AppFont.medium(14), color = Brand.ink)
        }
    }
}

/** Pickup → drop-off addresses with a dotted connector (iOS RouteSummary). */
@Composable
fun RouteSummary(pickup: String, dropOff: String, modifier: Modifier = Modifier, destinationName: String? = null) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(top = 6.dp)) {
            Box(Modifier.size(10.dp).background(Brand.ink, CircleShape))
            repeat(4) { Box(Modifier.padding(vertical = 2.dp).size(2.dp, 4.dp).background(Brand.border)) }
            Box(Modifier.size(10.dp).background(Brand.yellow, RoundedCornerShape(2.dp)))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Column {
                Text("Pickup", style = AppFont.regular(12), color = Brand.muted)
                Text(pickup.ifBlank { "—" }, style = AppFont.medium(14), color = Brand.ink, maxLines = 2)
            }
            Column {
                Text(destinationName?.takeIf { it.isNotBlank() } ?: "Drop-off", style = AppFont.regular(12), color = Brand.muted)
                Text(dropOff.ifBlank { "—" }, style = AppFont.medium(14), color = Brand.ink, maxLines = 2)
            }
        }
    }
}

/** Thin divider in the border colour. */
@Composable
fun Hairline(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(1.dp).background(Brand.border))
}
