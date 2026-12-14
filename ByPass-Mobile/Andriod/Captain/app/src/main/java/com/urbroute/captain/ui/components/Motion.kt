package com.urbroute.captain.ui.components

import android.provider.Settings
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

// Motion system: shared springs, pressable, appear, skeleton, pulse rings and the animated route illustration.
// Everything respects "Remove animations" (animator duration scale 0).

object Motion {
    fun <T> snappy() = spring<T>(dampingRatio = 0.82f, stiffness = Spring.StiffnessMediumLow)
    fun <T> gentle() = spring<T>(dampingRatio = 0.85f, stiffness = Spring.StiffnessLow)
}

/** True when the system "Remove animations" setting is on. */
@Composable
fun reduceMotion(): Boolean {
    val context = LocalContext.current
    return remember {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }
}

/** Shrinks slightly while pressed and springs back: tells the driver the tap landed. */
fun Modifier.pressable(onClick: () -> Unit, enabled: Boolean = true, scale: Float = 0.97f): Modifier = composed {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val animated = remember { Animatable(1f) }
    LaunchedEffect(pressed) { animated.animateTo(if (pressed) scale else 1f, spring(dampingRatio = 0.7f, stiffness = 900f)) }
    this
        .graphicsLayer { scaleX = animated.value; scaleY = animated.value }
        .clickable(interactionSource = interaction, indication = null, enabled = enabled, onClick = onClick)
}

/** Fades and lifts a view in the first time it shows. [delayMs] staggers lists. */
fun Modifier.appear(delayMs: Int = 0): Modifier = composed {
    val reduce = reduceMotion()
    val progress = remember { Animatable(if (reduce) 1f else 0f) }
    LaunchedEffect(Unit) {
        if (progress.value < 1f) {
            kotlinx.coroutines.delay(delayMs.toLong())
            progress.animateTo(1f, Motion.gentle())
        }
    }
    graphicsLayer {
        alpha = progress.value
        translationY = (1f - progress.value) * 12.dp.toPx()
    }
}

/** Soft moving highlight over a placeholder. */
fun Modifier.shimmer(): Modifier = composed {
    if (reduceMotion()) return@composed this
    val transition = rememberInfiniteTransition(label = "shimmer")
    val phase by transition.animateFloat(-1f, 1f, infiniteRepeatable(tween(1300, easing = LinearEasing)), label = "phase")
    drawWithContent {
        drawContent()
        val band = size.width * 0.6f
        val x = phase * size.width * 1.4f
        drawRect(
            Brush.horizontalGradient(
                listOf(Color.Transparent, Color.White.copy(alpha = 0.35f), Color.Transparent),
                startX = x, endX = x + band,
            ),
        )
    }
}

/** Placeholder shaped like the next-trip card, shown while trips load. */
@Composable
fun SkeletonTripCard(modifier: Modifier = Modifier) {
    val fill = Brand.border
    @Composable
    fun bar(width: Dp?, height: Dp) = Box(
        (if (width == null) Modifier.fillMaxWidth() else Modifier.width(width))
            .height(height)
            .background(fill, RoundedCornerShape(height / 2)),
    )
    Column(
        modifier
            .fillMaxWidth()
            .background(Brand.surface, RoundedCornerShape(22.dp))
            .shimmer()
            .padding(Spacing.l)
            .semantics { contentDescription = "Loading trips" },
        verticalArrangement = Arrangement.spacedBy(Spacing.m),
    ) {
        bar(70.dp, 10.dp)
        Row(horizontalArrangement = Arrangement.spacedBy(Spacing.m)) { bar(90.dp, 24.dp); bar(120.dp, 14.dp) }
        bar(null, 12.dp)
        bar(200.dp, 12.dp)
        Box(Modifier.fillMaxWidth().height(50.dp).background(fill, RoundedCornerShape(Radius.control)))
    }
}

/** Expanding rings behind a dot: "live" and "waiting" signals. */
@Composable
fun PulseRings(color: Color, modifier: Modifier = Modifier, size: Dp = 10.dp, count: Int = 2, periodMs: Int = 2000) {
    if (reduceMotion()) return
    val transition = rememberInfiniteTransition(label = "pulse")
    val t by transition.animateFloat(0f, 1f, infiniteRepeatable(tween(periodMs, easing = LinearEasing), RepeatMode.Restart), label = "t")
    Canvas(modifier.size(size * 2.8f)) {
        val base = size.toPx() / 2
        repeat(count) { index ->
            val progress = (t + index.toFloat() / count) % 1f
            drawCircle(
                color.copy(alpha = (1 - progress) * 0.7f),
                radius = base * (1 + progress * 1.8f),
                style = Stroke(1.5.dp.toPx()),
            )
        }
    }
}

enum class RouteIllustrationKind {
    /** Waiting for trips: the puck loops along the road. */
    Waiting,
    /** Every trip for the day is finished. */
    AllDone,
    /** Nothing to show yet (history, open trips): calmer loop, muted pin. */
    Quiet,
}

/**
 * The empty-state illustration: a driver puck travels a winding road to a pickup pin that pulses while
 * waiting. AllDone shows the finished route with a check and a one-off sparkle. Drawn on a Canvas, so it
 * follows the brand colours and dark mode.
 */
@Composable
fun RouteIllustration(kind: RouteIllustrationKind = RouteIllustrationKind.Waiting, modifier: Modifier = Modifier, height: Dp = 132.dp) {
    val reduce = reduceMotion()
    val period = if (kind == RouteIllustrationKind.Quiet) 5200f else 4200f
    val time = remember { mutableFloatStateOf(0f) }
    val burst = remember { Animatable(0f) }
    LaunchedEffect(kind, reduce) {
        if (kind == RouteIllustrationKind.AllDone) {
            if (!reduce) {
                kotlinx.coroutines.delay(250)
                burst.animateTo(1f, tween(900, easing = FastOutSlowInEasing))
            }
            return@LaunchedEffect
        }
        if (reduce) return@LaunchedEffect
        val start = withFrameMillis { it }
        var last = start
        while (true) {
            withFrameMillis {
                // 30 fps is plenty for this loop and halves the redraw work (more on 90/120 Hz screens).
                if (it - last >= 33) {
                    last = it
                    time.floatValue = (it - start).toFloat()
                }
            }
        }
    }
    val accent = if (kind == RouteIllustrationKind.AllDone) Brand.success else Brand.yellow
    val surface = Brand.surface
    val border = Brand.border
    val ink = Brand.ink
    val muted = Brand.muted
    val onYellow = Brand.onYellow
    val yellow = Brand.yellow

    // Own layer: redraws stay inside the illustration and never invalidate the panel around it.
    // drawWithCache builds the road and its measure once per size instead of on every frame.
    Spacer(modifier.widthIn(max = 260.dp).fillMaxWidth().height(height).graphicsLayer().drawWithCache {
        val w = size.width
        val h = size.height
        val road = Path().apply {
            moveTo(w * 0.12f, h * 0.82f)
            cubicTo(w * 0.34f, h * 0.86f, w * 0.26f, h * 0.56f, w * 0.5f, h * 0.56f)
            cubicTo(w * 0.74f, h * 0.56f, w * 0.66f, h * 0.38f, w * 0.84f, h * 0.4f)
        }
        val measure = PathMeasure().apply { setPath(road, false) }
        val length = measure.length
        val end = measure.getPosition(length)
        val start = measure.getPosition(0f)
        val travelled = Path()
        val roadBed = Stroke(14.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
        val travelledStroke = Stroke(5.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
        val blocks = listOf(
            floatArrayOf(0.2f, 0.18f, 0.2f, 0.26f), floatArrayOf(0.44f, 0.12f, 0.16f, 0.2f), floatArrayOf(0.6f, 0.66f, 0.22f, 0.2f),
        )
        onDrawBehind {
        val ms = time.floatValue
        val loop = (ms / period) % 1f
        val travel = when {
            kind == RouteIllustrationKind.AllDone -> 1f
            reduce -> 0.62f
            else -> ease(min(loop / 0.75f, 1f))
        }
        val arrived = kind == RouteIllustrationKind.AllDone || (!reduce && loop >= 0.75f)

        val puck = measure.getPosition(length * travel.coerceAtLeast(0.001f))

        // Backdrop blob.
        drawOval(accent.copy(alpha = 0.12f), topLeft = Offset(w * 0.09f, h * 0.06f), size = Size(w * 0.82f, h * 0.92f))
        // Map blocks.
        blocks.forEach { (x, y, bw, bh) ->
            drawRoundRect(surface.copy(alpha = 0.9f), Offset(w * x, h * y), Size(w * bw, h * bh), CornerRadius(5.dp.toPx()))
        }
        // Road bed and drifting centre dashes.
        drawPath(road, border, style = roadBed)
        drawPath(
            road, surface,
            style = Stroke(2.dp.toPx(), cap = StrokeCap.Round,
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 7.dp.toPx()), if (reduce) 0f else -(ms / 1000f) * 14.dp.toPx())),
        )
        // Travelled part.
        travelled.reset()
        measure.getSegment(0f, length * travel, travelled, true)
        drawPath(travelled, accent, style = travelledStroke)
        // Start dot.
        drawCircle(surface, 6.5.dp.toPx(), start)
        drawCircle(ink, 4.5.dp.toPx(), start)

        // Destination pin; hops once when the puck arrives.
        val hop = if (arrived && kind != RouteIllustrationKind.AllDone) sin(min((loop - 0.75f) / 0.12f, 1f) * PI.toFloat()) * 6.dp.toPx() else 0f
        val pin = Offset(end.x, end.y - 14.dp.toPx() - hop)
        if (kind == RouteIllustrationKind.Waiting && !arrived && !reduce) {
            val p = (ms / 1800f) % 1f
            repeat(2) { i ->
                val q = (p + i / 2f) % 1f
                drawCircle(accent.copy(alpha = (1 - q) * 0.7f), 9.dp.toPx() * (1 + q * 1.8f), pin, style = Stroke(1.5.dp.toPx()))
            }
        }
        drawCircle(surface, 17.dp.toPx(), pin)
        if (kind == RouteIllustrationKind.AllDone) {
            drawCircle(accent, 14.dp.toPx(), pin)
            val check = Path().apply {
                moveTo(pin.x - 6.dp.toPx(), pin.y)
                lineTo(pin.x - 1.5.dp.toPx(), pin.y + 4.5.dp.toPx())
                lineTo(pin.x + 6.5.dp.toPx(), pin.y - 4.dp.toPx())
            }
            drawPath(check, Color.White, style = Stroke(2.6.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
            sparkles(pin, accent, yellow, burst.value)
        } else {
            drawCircle(if (kind == RouteIllustrationKind.Quiet) muted.copy(alpha = 0.5f) else accent, 13.dp.toPx(), pin)
            drawCircle(onYellow, 4.dp.toPx(), pin)
        }

        // Driver puck, fading at the end of each loop.
        if (kind != RouteIllustrationKind.AllDone) {
            val alpha = if (loop > 0.93f) (1 - loop) / 0.07f else min(loop / 0.04f, 1f)
            val a = if (reduce) 1f else alpha.coerceIn(0f, 1f)
            drawCircle(Color.Black.copy(alpha = 0.12f * a), 11.dp.toPx(), puck + Offset(0f, 2.dp.toPx()))
            drawCircle(surface.copy(alpha = a), 10.dp.toPx(), puck)
            drawCircle(ink.copy(alpha = a), 6.dp.toPx(), puck)
        }
        }
    })
}

private fun DrawScope.sparkles(center: Offset, color: Color, yellow: Color, progress: Float) {
    // Hidden until it bursts, gone after: no dot is left on the check.
    if (progress <= 0f || progress >= 1f) return
    repeat(8) { index ->
        val angle = index / 8.0 * 2 * PI
        val distance = 30.dp.toPx() * progress
        drawCircle(
            (if (index % 2 == 0) color else yellow).copy(alpha = 1 - progress),
            2.5.dp.toPx(),
            Offset(center.x + (cos(angle) * distance).toFloat(), center.y - 4.dp.toPx() + (sin(angle) * distance).toFloat()),
        )
    }
}

private fun ease(t: Float): Float = if (t < 0.5f) 4 * t * t * t else 1 - (-2 * t + 2).pow(3) / 2
