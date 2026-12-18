package com.sanand.bypass.ui.mobility

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.outlined.Circle
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.sanand.bypass.data.mobility.AppMode
import com.sanand.bypass.data.mobility.MobilityMe
import com.sanand.bypass.data.mobility.MobilityRole
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Radius
import com.sanand.bypass.ui.theme.Spacing

/** Filled text field used by onboarding and profile editing: canvas fill, brand border when focused. */
@Composable
internal fun MobilityField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    leading: ImageVector? = null,
    prefix: String? = null,
    keyboardType: KeyboardType = KeyboardType.Text,
    capitalization: KeyboardCapitalization = KeyboardCapitalization.Words,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    enabled: Boolean = true,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        singleLine = true,
        enabled = enabled,
        placeholder = { Text(placeholder, style = AppFont.regular(16), color = Brand.muted.copy(alpha = 0.7f)) },
        leadingIcon = leading?.let { { Icon(it, null, tint = Brand.muted, modifier = Modifier.size(20.dp)) } },
        prefix = prefix?.let { { Text("$it ", style = AppFont.regular(16), color = Brand.ink) } },
        textStyle = AppFont.regular(16).copy(color = Brand.ink),
        keyboardOptions = KeyboardOptions(
            keyboardType = keyboardType,
            capitalization = if (keyboardType == KeyboardType.Text) capitalization else KeyboardCapitalization.None,
            autoCorrectEnabled = false,
        ),
        keyboardActions = keyboardActions,
        shape = RoundedCornerShape(Radius.control),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = Brand.primary,
            unfocusedBorderColor = Color.Transparent,
            disabledBorderColor = Color.Transparent,
            focusedContainerColor = Brand.surface,
            unfocusedContainerColor = Brand.surface,
            disabledContainerColor = Brand.surface,
            cursorColor = Brand.ink,
        ),
        modifier = modifier.fillMaxWidth(),
    )
}

@Composable
internal fun FieldTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, style = AppFont.medium(13), color = Brand.slate, modifier = modifier.padding(start = Spacing.xs))
}

/** Large selectable card (role choice, city choice). */
@Composable
internal fun ChoiceCard(
    title: String,
    subtitle: String?,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    multiSelect: Boolean = false,
    enabled: Boolean = true,
) {
    val shape = RoundedCornerShape(Radius.card)
    Row(
        modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Brand.surface)
            .border(if (selected) 2.dp else 1.dp, if (selected) Brand.primary else Brand.border, shape)
            .clickable(enabled = enabled, role = if (multiSelect) Role.Checkbox else Role.RadioButton, onClick = onClick)
            .semantics { this.selected = selected }
            .padding(Spacing.l),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        if (icon != null) {
            Box(
                Modifier.size(44.dp).clip(CircleShape).background(Brand.primary.copy(alpha = if (selected) 0.18f else 0.10f)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, null, tint = Brand.primary, modifier = Modifier.size(24.dp))
            }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = AppFont.semibold(16), color = Brand.ink)
            if (subtitle != null) Text(subtitle, style = AppFont.regular(13), color = Brand.muted)
        }
        Icon(
            if (selected) Icons.Filled.CheckCircle else Icons.Outlined.Circle,
            null,
            tint = if (selected) Brand.primary else Brand.border,
            modifier = Modifier.size(24.dp),
        )
    }
}

/** Short status shown next to a role, e.g. "Waiting for approval". Null when there is nothing to say. */
internal fun roleStatusText(me: MobilityMe, mode: AppMode): String? = when (mode) {
    AppMode.Organization -> null
    AppMode.Passenger -> null
    AppMode.Pilot -> {
        val role = me.role(MobilityRole.Pilot)
        when {
            role == null -> null
            role.isActive -> null
            else -> when (me.pilot?.verification) {
                "submitted" -> "Documents under review"
                "rejected" -> "Changes needed"
                else -> "Setup not finished"
            }
        }
    }
}
