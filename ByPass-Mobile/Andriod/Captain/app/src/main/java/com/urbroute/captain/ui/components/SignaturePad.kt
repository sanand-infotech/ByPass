package com.urbroute.captain.ui.components

import android.graphics.Bitmap
import android.graphics.Canvas as AndroidCanvas
import android.graphics.Paint
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Icon
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.vector.ImageVector
import com.urbroute.captain.ui.theme.Spacing
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import java.io.ByteArrayOutputStream

/** Strokes drawn on a [SignaturePad]. Export with [exportPng]. */
@Stable
class SignatureState {
    internal val strokes = mutableStateListOf<List<Offset>>()
    internal val current = mutableStateListOf<Offset>()
    internal var width = 0
    internal var height = 0

    val isEmpty: Boolean get() = strokes.isEmpty() && current.isEmpty()

    /** At least one finished stroke to undo. */
    val canUndo: Boolean get() = strokes.isNotEmpty()

    fun clear() {
        strokes.clear()
        current.clear()
    }

    /** Removes the last stroke. */
    fun undo() {
        current.clear()
        if (strokes.isNotEmpty()) strokes.removeAt(strokes.lastIndex)
    }

    /** Black ink on white, PNG bytes. Null when nothing is drawn. */
    fun exportPng(): ByteArray? {
        if (isEmpty || width <= 0 || height <= 0) return null
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val canvas = AndroidCanvas(bitmap)
        canvas.drawColor(android.graphics.Color.WHITE)
        val paint = Paint().apply {
            color = android.graphics.Color.BLACK
            strokeWidth = 6f
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
            isAntiAlias = true
        }
        for (stroke in strokes + listOf(current.toList())) {
            if (stroke.isEmpty()) continue
            val path = android.graphics.Path()
            path.moveTo(stroke[0].x, stroke[0].y)
            if (stroke.size == 1) path.lineTo(stroke[0].x + 0.1f, stroke[0].y)
            stroke.drop(1).forEach { path.lineTo(it.x, it.y) }
            canvas.drawPath(path, paint)
        }
        return ByteArrayOutputStream().use { out ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
            bitmap.recycle()
            out.toByteArray()
        }
    }
}

@Composable
fun rememberSignatureState() = remember { SignatureState() }

/** Finger signature box with a "Sign here" hint. Test tag `signature-pad`. */
@Composable
fun SignaturePad(state: SignatureState, modifier: Modifier = Modifier, height: Dp = 200.dp, onChange: () -> Unit = {}) {
    val ink = Brand.ink
    Box(
        modifier
            .fillMaxWidth()
            .height(height)
            .background(Brand.surface, RoundedCornerShape(Radius.control))
            .border(1.dp, Brand.border, RoundedCornerShape(Radius.control))
            .testTag("signature-pad"),
        contentAlignment = Alignment.Center,
    ) {
        if (state.isEmpty) Text("Sign here", style = AppFont.regular(15), color = Brand.muted)
        Canvas(
            Modifier
                .matchParentSize()
                .pointerInput(state) {
                    detectDragGestures(
                        onDragStart = { state.current.clear(); state.current.add(it) },
                        onDragEnd = {
                            state.strokes.add(state.current.toList())
                            state.current.clear()
                            onChange()
                        },
                        onDragCancel = {
                            state.strokes.add(state.current.toList())
                            state.current.clear()
                            onChange()
                        },
                    ) { change, _ ->
                        change.consume()
                        state.current.add(change.position)
                    }
                },
        ) {
            state.width = size.width.toInt()
            state.height = size.height.toInt()
            (state.strokes + listOf(state.current.toList())).forEach { stroke ->
                if (stroke.isEmpty()) return@forEach
                val path = Path().apply {
                    moveTo(stroke[0].x, stroke[0].y)
                    stroke.drop(1).forEach { lineTo(it.x, it.y) }
                }
                drawPath(path, ink, style = Stroke(3.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
            }
        }
    }
}

/** Undo and Retake for a signature pad, as outlined capsules. Retake wipes the pad so the signer can start again. */
@Composable
fun SignatureActions(canUndo: Boolean, canRetake: Boolean, onUndo: () -> Unit, onRetake: () -> Unit, modifier: Modifier = Modifier) {
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
        SignatureActionButton("Undo", Icons.AutoMirrored.Filled.Undo, canUndo, onUndo, Modifier.testTag("signature-undo"))
        SignatureActionButton("Retake", Icons.Filled.Refresh, canRetake, onRetake, Modifier.testTag("signature-retake"))
    }
}

@Composable
private fun SignatureActionButton(text: String, icon: ImageVector, enabled: Boolean, onClick: () -> Unit, modifier: Modifier) {
    val tint = if (enabled) Brand.slate else Brand.muted.copy(alpha = 0.5f)
    Row(
        modifier
            .heightIn(min = 36.dp)
            .alpha(if (enabled) 1f else 0.6f)
            .pressable(onClick = onClick, enabled = enabled)
            .border(1.dp, if (enabled) Brand.border else Brand.border.copy(alpha = 0.5f), CircleShape)
            .padding(horizontal = Spacing.m),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(icon, null, Modifier.size(16.dp), tint = tint)
        Text(text, style = AppFont.semibold(14), color = tint)
    }
}
