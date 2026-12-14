package com.urbroute.captain.ui.account

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.urbroute.captain.ui.components.pressable
import com.urbroute.captain.ui.theme.AppFont
import com.urbroute.captain.ui.theme.Brand
import com.urbroute.captain.ui.theme.Radius
import com.urbroute.captain.ui.theme.Spacing
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File

/** Longest side of a stored document photo. Larger camera images are scaled down before upload. */
private const val MAX_IMAGE_SIDE = 2048

/**
 * Largest PNG the app uploads. The portal rejects decoded images over 5 MB, and Vercel rejects request
 * bodies over 4.5 MB; the PNG travels base64-encoded (+33%), so 3 MB keeps the request near 4 MB.
 */
internal const val MAX_UPLOAD_BYTES = 3_000_000

/** Reads an image from [uri], applies EXIF rotation (API 28+), scales it down and returns PNG bytes. */
internal suspend fun imageToPng(context: Context, uri: Uri, maxSide: Int = MAX_IMAGE_SIDE): ByteArray? = withContext(Dispatchers.IO) {
    runCatching {
        val bitmap: Bitmap = if (Build.VERSION.SDK_INT >= 28) {
            val source = ImageDecoder.createSource(context.contentResolver, uri)
            ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                val w = info.size.width
                val h = info.size.height
                val longest = maxOf(w, h)
                if (longest > maxSide) {
                    val scale = maxSide.toFloat() / longest
                    decoder.setTargetSize((w * scale).toInt().coerceAtLeast(1), (h * scale).toInt().coerceAtLeast(1))
                }
            }
        } else {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            var sample = 1
            while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSide) sample *= 2
            val decoded = context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample })
            } ?: return@runCatching null
            val longest = maxOf(decoded.width, decoded.height)
            if (longest > maxSide) {
                val scale = maxSide.toFloat() / longest
                Bitmap.createScaledBitmap(decoded, (decoded.width * scale).toInt(), (decoded.height * scale).toInt(), true)
                    .also { if (it != decoded) decoded.recycle() }
            } else decoded
        }
        encodePngWithinLimit(bitmap)
    }.getOrNull()
}

/** PNG-encodes [bitmap], scaling it down step by step until it fits [MAX_UPLOAD_BYTES]. Recycles [bitmap]. */
private fun encodePngWithinLimit(bitmap: Bitmap): ByteArray {
    var current = bitmap
    while (true) {
        val bytes = ByteArrayOutputStream().use { out ->
            current.compress(Bitmap.CompressFormat.PNG, 100, out)
            out.toByteArray()
        }
        val longest = maxOf(current.width, current.height)
        if (bytes.size <= MAX_UPLOAD_BYTES || longest <= 640) {
            current.recycle()
            return bytes
        }
        val scaled = Bitmap.createScaledBitmap(
            current,
            (current.width * 0.8f).toInt().coerceAtLeast(1),
            (current.height * 0.8f).toInt().coerceAtLeast(1),
            true,
        )
        if (scaled != current) current.recycle()
        current = scaled
    }
}

/** Decodes PNG bytes for an on-screen preview. */
@Composable
internal fun rememberPreview(png: ByteArray?): ImageBitmap? = remember(png) {
    png?.let { runCatching { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() }.getOrNull() }
}

/** The chosen photo on white, rounded like iOS. */
@Composable
internal fun PhotoPreview(image: ImageBitmap, height: androidx.compose.ui.unit.Dp = 220.dp, modifier: Modifier = Modifier) {
    Image(
        image,
        contentDescription = "Selected photo",
        contentScale = ContentScale.Fit,
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .background(Color.White, RoundedCornerShape(Radius.card))
            .padding(Spacing.xs),
    )
}

/** Full-width capsule button (iOS Label in a Capsule). */
@Composable
internal fun CapsuleButton(
    text: String,
    icon: ImageVector,
    container: Color,
    content: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    busy: Boolean = false,
) {
    Row(
        modifier
            .fillMaxWidth()
            .pressable(onClick = onClick, enabled = !busy)
            .background(container, CircleShape)
            .padding(vertical = Spacing.m),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (busy) {
            CircularProgressIndicator(Modifier.size(18.dp), color = content, strokeWidth = 2.dp)
        } else {
            Icon(icon, null, Modifier.size(20.dp), tint = content)
        }
        Spacer(Modifier.size(Spacing.s))
        Text(text, style = AppFont.semibold(15), color = content)
    }
}

/** Launches the gallery photo picker and hands back the picked image as PNG bytes (null if unreadable). */
@Composable
internal fun rememberGalleryPicker(onLoading: (Boolean) -> Unit, onResult: (ByteArray?) -> Unit): () -> Unit {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            onLoading(true)
            scope.launch {
                val png = imageToPng(context, uri)
                onLoading(false)
                onResult(png)
            }
        }
    }
    return { launcher.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
}

/**
 * The system camera (`ACTION_IMAGE_CAPTURE`) writing to a file. With [preferFront], asks for the selfie camera
 * through the extras camera apps commonly read; apps that ignore them open their default camera.
 */
private class TakePictureContract(private val preferFront: Boolean) : ActivityResultContracts.TakePicture() {
    override fun createIntent(context: Context, input: Uri): Intent = super.createIntent(context, input).apply {
        if (preferFront) {
            putExtra("android.intent.extras.CAMERA_FACING", 1) // CameraCharacteristics.LENS_FACING_FRONT on old APIs
            putExtra("android.intent.extras.LENS_FACING_FRONT", 1)
            putExtra("android.intent.extra.USE_FRONT_CAMERA", true)
            putExtra("android.intent.extras.CAMERA_FACING_FRONT", 1)
        }
    }
}

/**
 * Shared photo input: camera (when the device has one) and gallery. Once a photo is chosen it is previewed
 * with Retake, Choose another and Remove, so a blurred or wrong photo is never a dead end.
 * Port of iOS `PhotoInputSection`. [onPng] gets null when the photo is removed.
 */
@Composable
internal fun PhotoInputSection(
    png: ByteArray?,
    onPng: (ByteArray?) -> Unit,
    modifier: Modifier = Modifier,
    /** Selfie camera first, for the profile photo. */
    preferFrontCamera: Boolean = false,
) {
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    var loading by remember { mutableStateOf(false) }
    var readError by remember { mutableStateOf<String?>(null) }
    var pendingCapture by rememberSaveable { mutableStateOf<String?>(null) }
    val hasCamera = remember { context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY) }

    fun deliver(bytes: ByteArray?) {
        if (bytes != null) {
            readError = null
            haptics.performHapticFeedback(HapticFeedbackType.Confirm)
            onPng(bytes)
        } else {
            readError = "That file could not be read. Please choose an image."
        }
    }

    val takePicture = rememberLauncherForActivityResult(remember(preferFrontCamera) { TakePictureContract(preferFrontCamera) }) { saved ->
        val path = pendingCapture
        pendingCapture = null
        if (saved && path != null) {
            val file = File(path)
            loading = true
            scope.launch {
                val bytes = imageToPng(context, Uri.fromFile(file))
                file.delete()
                loading = false
                deliver(bytes)
            }
        } else if (path != null) {
            File(path).delete()
        }
    }

    fun launchCamera() {
        val dir = File(context.cacheDir, "captures").apply { mkdirs() }
        val file = File(dir, "capture-${System.currentTimeMillis()}.jpg")
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
        pendingCapture = file.absolutePath
        takePicture.launch(uri)
    }

    val cameraPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) launchCamera()
        else readError = "Camera access is off. Allow it in Settings, or upload from the gallery."
    }

    val openGallery = rememberGalleryPicker(onLoading = { loading = it }, onResult = ::deliver)

    fun openCamera() {
        readError = null
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            launchCamera()
        } else {
            cameraPermission.launch(Manifest.permission.CAMERA)
        }
    }

    fun chooseFromGallery() {
        readError = null
        openGallery()
    }

    Column(modifier.fillMaxWidth().animateContentSize(), verticalArrangement = Arrangement.spacedBy(Spacing.m)) {
        val preview = rememberPreview(png)
        if (preview != null) {
            Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                Box {
                    PhotoPreview(preview, height = 240.dp)
                    Box(
                        Modifier
                            .align(Alignment.TopEnd)
                            .padding(Spacing.s)
                            .size(32.dp)
                            .background(Color.Black.copy(alpha = 0.55f), CircleShape)
                            .pressable(onClick = { readError = null; onPng(null) })
                            .semantics { contentDescription = "Remove photo" }
                            .testTag("photo-remove"),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(Icons.Filled.Close, null, Modifier.size(16.dp), tint = Color.White)
                    }
                }
                Text(
                    "Check that every detail is sharp and readable before saving.",
                    style = AppFont.regular(12), color = Brand.muted, modifier = Modifier.fillMaxWidth(),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
                    OutlinedCapsuleButton(
                        "Retake photo", Icons.Filled.Refresh,
                        onClick = { if (hasCamera) openCamera() else chooseFromGallery() },
                        busy = loading,
                        modifier = Modifier.weight(1f).testTag("photo-retake"),
                    )
                    if (hasCamera) {
                        OutlinedCapsuleButton(
                            "Choose another", Icons.Filled.PhotoLibrary,
                            onClick = ::chooseFromGallery,
                            modifier = Modifier.weight(1f).testTag("photo-choose-another"),
                        )
                    }
                }
            }
        } else {
            if (hasCamera) {
                CapsuleButton(
                    "Take photo", Icons.Filled.CameraAlt, Brand.yellow, Brand.onYellow,
                    onClick = ::openCamera,
                    busy = loading,
                    modifier = Modifier.testTag("take-photo"),
                )
            }
            CapsuleButton(
                "Upload from gallery", Icons.Filled.PhotoLibrary, Brand.surface, Brand.ink,
                onClick = ::chooseFromGallery,
                modifier = Modifier.testTag("upload-from-gallery"),
            )
        }
        ErrorText(readError)
    }
}

/** Half-width outlined capsule, for the actions under a photo preview. */
@Composable
private fun OutlinedCapsuleButton(
    text: String,
    icon: ImageVector,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    busy: Boolean = false,
) {
    Row(
        modifier
            .pressable(onClick = onClick, enabled = !busy)
            .background(Brand.surface, CircleShape)
            .border(1.dp, Brand.border, CircleShape)
            .padding(vertical = Spacing.m, horizontal = Spacing.s),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (busy) {
            CircularProgressIndicator(Modifier.size(16.dp), color = Brand.ink, strokeWidth = 2.dp)
        } else {
            Icon(icon, null, Modifier.size(18.dp), tint = Brand.ink)
        }
        Spacer(Modifier.size(Spacing.xs + 2.dp))
        Text(text, style = AppFont.semibold(14), color = Brand.ink, maxLines = 1)
    }
}
