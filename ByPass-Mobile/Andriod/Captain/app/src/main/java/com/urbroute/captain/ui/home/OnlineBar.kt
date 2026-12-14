package com.urbroute.captain.ui.home

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.urbroute.captain.ui.components.Motion
import com.urbroute.captain.ui.components.PulseRings
import com.urbroute.captain.ui.components.pressable
import com.urbroute.captain.ui.components.rememberLocationPermission
import com.urbroute.captain.ui.state.DrivingController
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Spacing

/** Top control on the map: a single, large Go online / Go offline action. Port of iOS OnlineBar. */
@Composable
fun OnlineBar(
    driving: DrivingController,
    modifier: Modifier = Modifier,
    /** Go online / Go offline. Home routes it through the pull-out / pull-in sheet so the shift stays in sync. */
    onToggle: (() -> Unit)? = null,
) {
    val isDriving = driving.mode == DrivingController.Mode.Driving
    val haptics = LocalHapticFeedback.current
    val requestLocation = rememberLocationPermission()
    val shape = RoundedCornerShape(22.dp)

    // Success when going online, a light tap when going offline (not on first show).
    val first = remember { booleanArrayOf(true) }
    LaunchedEffect(isDriving) {
        if (first[0]) { first[0] = false; return@LaunchedEffect }
        haptics.performHapticFeedback(if (isDriving) HapticFeedbackType.Confirm else HapticFeedbackType.ContextClick)
    }

    val dot by animateColorAsState(if (isDriving) Brand.success else Brand.muted, Motion.snappy(), label = "dot")
    val buttonFill by animateColorAsState(if (isDriving) Brand.canvas else Brand.yellow, Motion.snappy(), label = "fill")
    val buttonText by animateColorAsState(if (isDriving) Brand.ink else Brand.onYellow, Motion.snappy(), label = "text")

    Column(
        modifier
            .fillMaxWidth()
            .shadow(16.dp, shape, ambientColor = Color.Black.copy(alpha = 0.12f), spotColor = Color.Black.copy(alpha = 0.12f))
            .background(Brand.surface.copy(alpha = 0.94f), shape)
            .padding(Spacing.m)
            .animateContentSize(Motion.snappy()),
        verticalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
            Box(Modifier.size(22.dp), contentAlignment = Alignment.Center) {
                if (isDriving) PulseRings(Brand.success, size = 10.dp, count = 2, periodMs = 1800)
                Box(Modifier.size(10.dp).background(dot, CircleShape))
            }
            AnimatedContent(isDriving, transitionSpec = { fadeIn() togetherWith fadeOut() }, label = "online", modifier = Modifier.weight(1f)) { online ->
                Column {
                    Text(if (online) "You're online" else "You're offline", style = AppFont.semibold(16), color = Brand.ink)
                    Text(if (online) "Sharing live location" else "Go online to receive trips", style = AppFont.regular(12), color = Brand.muted)
                }
            }
            Spacer(Modifier.width(Spacing.xs))
            Box(
                Modifier
                    .background(buttonFill, CircleShape)
                    .pressable(onClick = {
                        when {
                            onToggle != null -> onToggle()
                            isDriving -> driving.goOnBreak()
                            else -> requestLocation { driving.startDriving() }
                        }
                    })
                    .testTag("online-toggle")
                    .padding(horizontal = Spacing.l, vertical = Spacing.s + 2.dp),
            ) {
                Text(if (isDriving) "Go offline" else "Go online", style = AppFont.semibold(15), color = buttonText)
            }
        }
        AnimatedVisibility(driving.message != null, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
            Text(driving.message.orEmpty(), style = AppFont.medium(12), color = Brand.danger, modifier = Modifier.fillMaxWidth())
        }
    }
}

/**
 * With the online button gone (pull out / pull in drive it), location problems still need to be seen:
 * e.g. location permission off after a pull-out, or reports failing. Hidden when all is well.
 */
@Composable
fun LocationIssueBanner(driving: DrivingController, modifier: Modifier = Modifier) {
    val requestLocation = rememberLocationPermission()
    val shape = RoundedCornerShape(16.dp)
    AnimatedVisibility(driving.message != null, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
        Row(
            modifier
                .fillMaxWidth()
                .shadow(12.dp, shape, ambientColor = Color.Black.copy(alpha = 0.12f), spotColor = Color.Black.copy(alpha = 0.12f))
                .background(Brand.surface.copy(alpha = 0.96f), shape)
                .padding(horizontal = Spacing.m, vertical = Spacing.s)
                .testTag("location-issue"),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Spacing.s),
        ) {
            Box(Modifier.size(8.dp).background(Brand.danger, CircleShape))
            Text(driving.message.orEmpty(), style = AppFont.medium(12), color = Brand.ink, modifier = Modifier.weight(1f))
            Box(
                Modifier
                    .background(Brand.yellow, CircleShape)
                    .pressable(onClick = { driving.clearMessage(); requestLocation { driving.startDriving() } })
                    .padding(horizontal = Spacing.m, vertical = Spacing.xs + 2.dp),
            ) {
                Text("Retry", style = AppFont.semibold(13), color = Brand.onYellow)
            }
        }
    }
}
