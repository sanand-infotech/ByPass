package com.sanand.bypass.ui.shift

import com.sanand.bypass.core.Distance
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.LocalCafe
import androidx.compose.material.icons.filled.LocationOff
import androidx.compose.material.icons.filled.WifiTethering
import androidx.compose.material.icons.filled.NorthEast
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.SouthWest
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material.icons.outlined.PinDrop
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.sanand.bypass.data.PullDraft
import com.sanand.bypass.data.PullType
import com.sanand.bypass.data.model.LatLon
import com.sanand.bypass.location.Geo
import com.sanand.bypass.ui.components.Motion
import com.sanand.bypass.ui.components.PulseRings
import com.sanand.bypass.ui.components.pressable
import com.sanand.bypass.ui.components.rememberLocationPermission
import com.sanand.bypass.ui.components.shimmer
import com.sanand.bypass.ui.state.LocalShift
import com.sanand.bypass.ui.state.ShiftViewModel
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Radius
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.osmdroid.config.Configuration
import org.osmdroid.tileprovider.tilesource.TileSourceFactory
import org.osmdroid.util.GeoPoint
import org.osmdroid.views.CustomZoomButtonsController
import org.osmdroid.views.MapView
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlin.math.max
import kotlin.math.roundToInt

/** Where the sheet is with the automatic location capture. */
private sealed interface LocationState {
    data object Locating : LocationState
    data class Found(val point: LatLon, val accuracy: Double) : LocationState
    data object Denied : LocationState
    data object Unavailable : LocationState
}

/**
 * Confirm a pull-out (start shift) or pull-in (end shift). Time and location are captured
 * automatically; the driver adds the odometer reading. Port of iOS PullSheet.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PullSheet(type: PullType, onDismiss: () -> Unit, onSaved: (PullType) -> Unit) {
    val shift = LocalShift.current
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    val focusManager = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val scope = rememberCoroutineScope()
    val requestPermission = rememberLocationPermission()

    // Until the driver edits it, the time follows the clock, so the shown, button and saved times all agree.
    var clockNow by remember { mutableStateOf(Instant.now()) }
    var editedTime by remember { mutableStateOf<Instant?>(null) }
    val time = editedTime ?: clockNow
    var editingTime by remember { mutableStateOf(false) }
    var odometer by remember { mutableStateOf("") }
    var odometerFocused by remember { mutableStateOf(false) }
    var location by remember { mutableStateOf<LocationState>(LocationState.Locating) }
    var address by remember { mutableStateOf<String?>(null) }
    var isSaving by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var saved by remember { mutableStateOf(false) }
    val focus = remember { FocusRequester() }

    val savingNow by rememberUpdatedState(isSaving)
    val sheetState = rememberModalBottomSheetState(
        skipPartiallyExpanded = true,
        confirmValueChange = { it != SheetValue.Hidden || !savingNow },
    )

    val accent = if (type == PullType.PullOut) Brand.success else Brand.info
    // The reading to check against: the open shift's pull-out for a pull-in, the last pull-in for a pull-out.
    // Back from a break today (not the first pull-out of the day).
    val isResuming = type == PullType.PullOut && shift?.status is ShiftViewModel.Status.OnBreak
    // A pull-in is checked against its pull-out; a pull-out only after a break today. On a new day the
    // vehicle may be a different one, so yesterday's reading must not block it.
    val startOdometer = if (type == PullType.PullIn) shift?.openPullOut?.odometerValue
        else if (isResuming) shift?.lastPullIn?.odometerValue else null
    val odometerValue = odometer.toDoubleOrNull()
    val odometerProblem: String? = when {
        odometer.isEmpty() -> null
        odometerValue == null -> "Numbers only."
        startOdometer != null && odometerValue < startOdometer ->
            if (type == PullType.PullIn) "Lower than your pull-out reading (${startOdometer.toLong()})."
            else "Lower than your last pull-in reading (${startOdometer.toLong()})."
        type == PullType.PullIn && startOdometer != null && odometerValue - startOdometer > 1_000 ->
            "That is over 1,000 km since pull-out. Please check it."
        else -> null
    }
    val canSave = shift != null && odometerValue != null && odometerProblem == null &&
        location != LocationState.Locating && !isSaving

    fun locate() {
        location = LocationState.Locating
        address = null
        requestPermission { granted ->
            if (!granted) {
                location = LocationState.Denied
                return@requestPermission
            }
            scope.launch {
                when (val fix = Geo.fix()) {
                    is Geo.Fix.Success -> {
                        val point = LatLon(fix.location.latitude, fix.location.longitude)
                        location = LocationState.Found(point, max(fix.location.accuracy.toDouble(), 1.0))
                        address = Geo.address(point)
                    }
                    Geo.Fix.Denied -> location = LocationState.Denied
                    Geo.Fix.Unavailable -> location = LocationState.Unavailable
                }
            }
        }
    }

    // Keyboard up straight away: the reading is the only thing to type.
    LaunchedEffect(Unit) {
        delay(450)
        runCatching { focus.requestFocus() }
        keyboard?.show()
    }
    LaunchedEffect(Unit) { locate() }
    // Tick the clock; only recompose when the shown minute changes.
    LaunchedEffect(Unit) {
        while (true) {
            delay(1_000)
            val now = Instant.now()
            if (now.epochSecond / 60 != clockNow.epochSecond / 60) clockNow = now
        }
    }

    fun save() {
        val model = shift ?: return
        val value = odometerValue ?: return
        focusManager.clearFocus()
        isSaving = true
        errorText = null
        // Never edited: the real moment of saving (and show it, so the display matches what is saved).
        val savedTime = editedTime ?: Instant.now().also { clockNow = it }
        val draft = PullDraft(
            type = type,
            time = savedTime,
            odometer = value.toLong().toString(),
            coordinate = (location as? LocationState.Found)?.point,
            address = address,
        )
        scope.launch {
            try {
                model.record(draft)
            } catch (e: Exception) {
                isSaving = false
                haptics.performHapticFeedback(HapticFeedbackType.Reject)
                errorText = "We could not save your ${type.title.lowercase()}. Check your connection and try again."
                return@launch
            }
            saved = true
            isSaving = false
            haptics.performHapticFeedback(HapticFeedbackType.Confirm)
            try {
                delay(350)
                sheetState.hide()
            } finally {
                onSaved(type)
                onDismiss()
            }
        }
    }

    ModalBottomSheet(
        onDismissRequest = { if (!isSaving) onDismiss() },
        sheetState = sheetState,
        containerColor = Brand.canvas,
        dragHandle = null,
    ) {
        Column(Modifier.fillMaxWidth()) {
            // Title bar. Swipe down or system back dismisses (not while saving).
            Box(Modifier.fillMaxWidth().height(52.dp).padding(horizontal = Spacing.s)) {
                Text(type.title, style = AppFont.semibold(17), color = Brand.ink, modifier = Modifier.align(Alignment.Center))
            }

            Column(
                Modifier
                    .weight(1f, fill = false)
                    .verticalScroll(rememberScrollState())
                    .padding(Spacing.l)
                    .animateContentSize(Motion.snappy()),
                verticalArrangement = Arrangement.spacedBy(Spacing.l),
            ) {
                Header(type, accent, saved)

                // ODOMETER
                SheetCard(Modifier.animateContentSize(Motion.snappy())) {
                    SectionLabel("ODOMETER")
                    val borderColor = when {
                        odometerProblem != null -> Brand.danger
                        odometerFocused -> Brand.primary
                        else -> Color.Transparent
                    }
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(Radius.control))
                            .background(Brand.canvas)
                            .border(1.5.dp, borderColor, RoundedCornerShape(Radius.control))
                            // The whole box takes the tap, not just the line of text.
                            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {
                                runCatching { focus.requestFocus() }
                                keyboard?.show()
                            }
                            .padding(horizontal = Spacing.m, vertical = Spacing.s),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.weight(1f).heightIn(min = 44.dp), contentAlignment = Alignment.CenterStart) {
                            val style = AppFont.bold(26).copy(color = Brand.ink, fontFeatureSettings = "tnum")
                            if (odometer.isEmpty()) {
                                Text("Enter reading", style = style.copy(color = Brand.muted.copy(alpha = 0.6f)))
                            }
                            BasicTextField(
                                value = odometer,
                                // Keep 0-9 only (also from a hardware keyboard or paste), at most 7 digits.
                                onValueChange = { new -> odometer = new.filter { it in '0'..'9' }.take(7) },
                                singleLine = true,
                                textStyle = style,
                                cursorBrush = SolidColor(Brand.ink),
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = KeyboardType.Number,
                                    imeAction = ImeAction.Done,
                                    autoCorrectEnabled = false,
                                ),
                                keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .focusRequester(focus)
                                    .onFocusChanged { odometerFocused = it.isFocused }
                                    .testTag("odometer-field"),
                            )
                        }
                        Text(Distance.UNIT, style = AppFont.medium(15), color = Brand.muted)
                    }
                    when {
                        odometerProblem != null ->
                            Text(odometerProblem, style = AppFont.regular(12), color = Brand.danger, modifier = Modifier.testTag("odometer-problem"))
                        type == PullType.PullOut && startOdometer != null && isResuming ->
                            Text("Your last pull-in reading was ${startOdometer.toLong()}.", style = AppFont.regular(12), color = Brand.muted)
                        type == PullType.PullIn && startOdometer != null && odometerValue != null ->
                            Text(
                                "Shift distance: ${(odometerValue - startOdometer).toLong()} ${Distance.UNIT} (pull-out reading ${startOdometer.toLong()})",
                                style = AppFont.medium(12), color = Brand.success,
                            )
                        type == PullType.PullIn && startOdometer != null ->
                            Text("Pull-out reading was ${startOdometer.toLong()}.", style = AppFont.regular(12), color = Brand.muted)
                        else ->
                            Text("The number on the vehicle's dashboard.", style = AppFont.regular(12), color = Brand.muted)
                    }
                }

                // TIME
                SheetCard {
                    SectionLabel("TIME")
                    Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                        AnimatedContent(
                            ShiftFormat.clock(context, time),
                            transitionSpec = {
                                (slideInVertically { it / 2 } + fadeIn()) togetherWith (slideOutVertically { -it / 2 } + fadeOut())
                            },
                            label = "time",
                        ) { Text(it, style = AppFont.bold(34), color = Brand.ink) }
                        Text(
                            ShiftFormat.weekdayMonthDay(time),
                            style = AppFont.regular(14), color = Brand.muted,
                            modifier = Modifier.weight(1f).padding(bottom = 8.dp),
                        )
                        TextButton(onClick = { editingTime = true }, modifier = Modifier.testTag("pull-edit-time")) {
                            Text("Edit", style = AppFont.semibold(14), color = Brand.info)
                        }
                    }
                }

                // LOCATION
                SheetCard(Modifier.animateContentSize(Motion.snappy())) {
                    SectionLabel("LOCATION")
                    AnimatedContent(
                        location,
                        contentKey = { it::class },
                        transitionSpec = { fadeIn() togetherWith fadeOut() },
                        label = "location",
                    ) { state ->
                        when (state) {
                            LocationState.Locating -> Row(
                                Modifier
                                    .fillMaxWidth()
                                    .heightIn(min = 120.dp)
                                    .clip(RoundedCornerShape(Radius.control))
                                    .background(Brand.canvas)
                                    .shimmer(),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                CircularProgressIndicator(Modifier.size(20.dp), color = Brand.slate, strokeWidth = 2.dp)
                                Spacer(Modifier.width(Spacing.m))
                                Text("Finding your location…", style = AppFont.medium(15), color = Brand.slate)
                            }
                            is LocationState.Found -> Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                                MiniMap(state.point, accent)
                                Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                                    Icon(Icons.Outlined.PinDrop, null, Modifier.size(20.dp), tint = accent)
                                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                        val shown = address
                                        Text(
                                            shown ?: "Looking up the address…",
                                            style = AppFont.semibold(15),
                                            color = if (shown == null) Brand.muted else Brand.ink,
                                            modifier = if (shown == null) Modifier.shimmer() else Modifier,
                                        )
                                        Text(
                                            "Accurate to about ${state.accuracy.roundToInt()} m",
                                            style = AppFont.regular(12), color = Brand.muted,
                                        )
                                    }
                                    IconButton(onClick = ::locate, modifier = Modifier.size(32.dp)) {
                                        Icon(Icons.Filled.Refresh, "Find location again", tint = Brand.info)
                                    }
                                }
                            }
                            LocationState.Denied -> LocationProblem(
                                "Location is off for ByPass",
                                "You can still save, but dispatch will not see where the shift started. Turn on Location in Settings.",
                                "Open Settings",
                            ) {
                                val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
                                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                runCatching { context.startActivity(intent) }
                            }
                            LocationState.Unavailable -> LocationProblem(
                                "Could not get your location",
                                "Move to an open area and try again, or save without it.",
                                "Try again",
                                ::locate,
                            )
                        }
                    }
                }

                OnlineNote(type, isResuming, accent)

                AnimatedVisibility(errorText != null, enter = fadeIn(), exit = fadeOut()) {
                    Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s), verticalAlignment = Alignment.Top) {
                        Icon(Icons.Filled.Warning, null, Modifier.size(16.dp), tint = Brand.danger)
                        Text(errorText.orEmpty(), style = AppFont.regular(13), color = Brand.danger)
                    }
                }
            }

            // Save bar.
            // Same style for pull-out and pull-in: readable in light and dark.
            val onSave = Brand.onPrimary
            Box(Modifier.fillMaxWidth().background(Brand.surface).padding(horizontal = Spacing.l, vertical = Spacing.m)) {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 52.dp)
                        .alpha(if (canSave || isSaving) 1f else 0.45f)
                        .pressable(onClick = ::save, enabled = canSave)
                        .background(Brand.primary, RoundedCornerShape(Radius.pill))
                        .testTag("pull-save"),
                    contentAlignment = Alignment.Center,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                        if (isSaving) CircularProgressIndicator(Modifier.size(18.dp), color = onSave, strokeWidth = 2.dp)
                        Text(
                            if (isSaving) "Saving…" else "${type.title} at ${ShiftFormat.clock(context, time)}",
                            style = AppFont.semibold(16), color = onSave,
                        )
                    }
                }
            }
        }
    }

    if (editingTime) {
        // Up to now. A pull-in can't be before its pull-out (which may be yesterday, for an overnight shift);
        // a pull-out after a break can't be before the last pull-in.
        val zone = ZoneId.systemDefault()
        val now = Instant.now()
        var start = LocalDate.now().atStartOfDay(zone).toInstant()
        val out = shift?.openPullOut?.time
        val back = shift?.lastPullIn?.time
        if (type == PullType.PullIn && out != null) start = out
        if (type == PullType.PullOut && back != null && back > start) start = back
        val end = if (now > start) now else start
        val local = time.atZone(zone)
        val pickerState = rememberTimePickerState(
            initialHour = local.hour,
            initialMinute = local.minute,
            is24Hour = android.text.format.DateFormat.is24HourFormat(context),
        )
        AlertDialog(
            onDismissRequest = { editingTime = false },
            containerColor = Brand.surface,
            title = { Text("Time", style = AppFont.semibold(18), color = Brand.ink) },
            text = {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
                    TimePicker(
                        state = pickerState,
                        colors = TimePickerDefaults.colors(
                            clockDialColor = Brand.canvas,
                            selectorColor = Brand.primary,
                            timeSelectorSelectedContainerColor = Brand.primary.copy(alpha = 0.35f),
                            periodSelectorSelectedContainerColor = Brand.primary.copy(alpha = 0.35f),
                        ),
                    )
                    Text("Only change this if you forgot to record it on time.", style = AppFont.regular(12), color = Brand.muted)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    var picked = LocalDate.now().atTime(LocalTime.of(pickerState.hour, pickerState.minute)).atZone(zone).toInstant()
                    // The picker has no date: a time later than now on an overnight shift means yesterday.
                    if (picked > end && picked.minus(java.time.Duration.ofDays(1)) >= start) picked = picked.minus(java.time.Duration.ofDays(1))
                    editedTime = when {
                        picked < start -> start
                        picked > end -> end
                        else -> picked
                    }
                    editingTime = false
                }) { Text("Done", style = AppFont.semibold(15), color = Brand.info) }
            },
            dismissButton = {
                TextButton(onClick = { editingTime = false }) { Text("Cancel", style = AppFont.medium(15), color = Brand.info) }
            },
        )
    }
}

@Composable
private fun Header(type: PullType, accent: Color, saved: Boolean) {
    val bounce = remember { Animatable(1f) }
    LaunchedEffect(saved) {
        if (saved) {
            bounce.animateTo(1.25f, spring(dampingRatio = 0.5f, stiffness = 1200f))
            bounce.animateTo(1f, spring(dampingRatio = 0.45f, stiffness = 600f))
        }
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
        Box(
            Modifier.size(34.dp).scale(bounce.value).background(accent, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                if (type == PullType.PullOut) Icons.Filled.NorthEast else Icons.Filled.SouthWest,
                null, Modifier.size(20.dp), tint = Color.White,
            )
        }
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(type.actionTitle, style = AppFont.bold(22), color = Brand.ink)
            Text(
                if (type == PullType.PullOut) "Record when and where you take the vehicle out."
                else "Record when and where you bring the vehicle back.",
                style = AppFont.regular(13), color = Brand.muted,
            )
        }
    }
}

/** What saving does: pull out starts sharing location (online), pull in stops it (offline). */
@Composable
private fun OnlineNote(type: PullType, isResuming: Boolean, accent: Color) {
    val text = when {
        type == PullType.PullIn -> "Saving stops sharing your location and starts a break. Pull out again to continue."
        isResuming -> "Welcome back. Saving ends your break and starts sharing your location to receive trips."
        else -> "Saving starts sharing your live location, so you receive trips."
    }
    Row(
        Modifier
            .fillMaxWidth()
            .background(accent.copy(alpha = 0.10f), RoundedCornerShape(Radius.card))
            .padding(Spacing.m)
            .testTag("pull-online-note"),
        horizontalArrangement = Arrangement.spacedBy(Spacing.s),
        verticalAlignment = Alignment.Top,
    ) {
        Icon(
            if (type == PullType.PullOut) Icons.Filled.WifiTethering else Icons.Filled.LocalCafe,
            null, Modifier.size(16.dp), tint = accent,
        )
        Text(text, style = AppFont.regular(13), color = Brand.slate)
    }
}

@Composable
private fun SheetCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier
            .fillMaxWidth()
            .background(Brand.surface, RoundedCornerShape(Radius.card))
            .padding(Spacing.l),
        verticalArrangement = Arrangement.spacedBy(Spacing.s),
        content = content,
    )
}

@Composable
private fun SectionLabel(text: String) {
    Text(text, style = AppFont.semibold(11).copy(letterSpacing = 0.8.sp), color = Brand.muted)
}

@Composable
private fun LocationProblem(title: String, message: String, actionTitle: String, action: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Icon(Icons.Filled.LocationOff, null, Modifier.size(18.dp), tint = Brand.warning)
            Text(title, style = AppFont.semibold(15), color = Brand.warning)
        }
        Text(message, style = AppFont.regular(13), color = Brand.slate)
        TextButton(onClick = action, contentPadding = androidx.compose.foundation.layout.PaddingValues(0.dp)) {
            Text(actionTitle, style = AppFont.semibold(14), color = Brand.info)
        }
    }
}

/** Small non-interactive map with a pulsing dot at [point]. */
@Composable
private fun MiniMap(point: LatLon, accent: Color) {
    val surface = Brand.surface
    Box(
        Modifier
            .fillMaxWidth()
            .height(140.dp)
            .clip(RoundedCornerShape(Radius.control))
            .background(Brand.canvas)
            .semantics { contentDescription = "Map of your location" },
        contentAlignment = Alignment.Center,
    ) {
        AndroidView(
            factory = { ctx ->
                Configuration.getInstance().userAgentValue = ctx.packageName
                MapView(ctx).apply {
                    setTileSource(TileSourceFactory.MAPNIK)
                    setMultiTouchControls(false)
                    zoomController.setVisibility(CustomZoomButtonsController.Visibility.NEVER)
                    isClickable = false
                    setOnTouchListener { _, _ -> true }
                    controller.setZoom(17.0)
                    controller.setCenter(GeoPoint(point.latitude, point.longitude))
                }
            },
            update = { it.controller.setCenter(GeoPoint(point.latitude, point.longitude)) },
            onRelease = { it.onDetach() },
            modifier = Modifier.matchParentSize(),
        )
        Box(contentAlignment = Alignment.Center) {
            PulseRings(accent, size = 16.dp, count = 2, periodMs = 2000)
            Box(Modifier.size(22.dp).background(surface, CircleShape))
            Box(Modifier.size(14.dp).background(accent, CircleShape))
        }
    }
}
