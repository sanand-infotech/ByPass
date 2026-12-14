package com.urbroute.captain.ui.home

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.drawable.BitmapDrawable
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.urbroute.captain.data.model.LatLon
import com.urbroute.captain.location.Geo
import com.urbroute.captain.ui.components.pressable
import com.urbroute.captain.ui.theme.Brand
import org.osmdroid.config.Configuration
import org.osmdroid.tileprovider.tilesource.TileSourceFactory
import org.osmdroid.util.GeoPoint
import org.osmdroid.views.CustomZoomButtonsController
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.Marker
import org.osmdroid.views.overlay.TilesOverlay
import org.osmdroid.views.overlay.mylocation.GpsMyLocationProvider
import org.osmdroid.views.overlay.mylocation.MyLocationNewOverlay

/** A pickup pin on the home map. */
data class TripPin(val id: Long, val title: String, val point: LatLon, val color: Color)

/** San Francisco, where the sample trips are, used when there is no trip to centre on. */
private val FallbackCenter = GeoPoint(37.7825, -122.4100)
private const val DefaultZoom = 13.5

/** Map state that outlives recompositions: the view, the pins it shows, and whether it was centred yet. */
private class MapHolder(val view: MapView) {
    var shownPins: List<TripPin>? = null
    var centred = false
    var locationOverlay: MyLocationNewOverlay? = null
}

/**
 * OpenStreetMap (osmdroid) with pickup pins, the driver's position when location is allowed, and a
 * "my location" button. Centres on [focus] the first time it is known, otherwise on San Francisco.
 */
@Composable
fun TripMap(pins: List<TripPin>, focus: LatLon?, modifier: Modifier = Modifier, locateButtonModifier: Modifier = Modifier) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val dark = Brand.isDark
    val holder = remember { MapHolder(createMapView(context)) }

    DisposableEffect(lifecycle, holder) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> {
                    holder.view.onResume()
                    holder.locationOverlay?.enableMyLocation()
                }
                Lifecycle.Event.ON_PAUSE -> {
                    holder.locationOverlay?.disableMyLocation()
                    holder.view.onPause()
                }
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) holder.view.onResume()
        onDispose {
            lifecycle.removeObserver(observer)
            holder.locationOverlay?.disableMyLocation()
            holder.view.onPause()
            holder.view.onDetach()
        }
    }

    Box(modifier) {
        AndroidView(
            factory = { holder.view },
            update = { map ->
                map.overlayManager.tilesOverlay.setColorFilter(if (dark) TilesOverlay.INVERT_COLORS else null)
                ensureLocationOverlay(holder)
                if (holder.shownPins != pins) {
                    holder.shownPins = pins
                    map.overlays.removeAll { it is Marker }
                    pins.forEach { pin ->
                        map.overlays.add(
                            Marker(map).apply {
                                position = GeoPoint(pin.point.latitude, pin.point.longitude)
                                title = pin.title
                                icon = pinDrawable(map.context, pin.color.toArgb())
                                setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                            },
                        )
                    }
                    map.invalidate()
                }
                if (!holder.centred && focus != null) {
                    holder.centred = true
                    map.controller.animateTo(GeoPoint(focus.latitude, focus.longitude), DefaultZoom, 600L)
                }
            },
        )

        Box(
            locateButtonModifier
                .size(44.dp)
                .shadow(8.dp, CircleShape)
                .background(Brand.surface, CircleShape)
                .pressable(onClick = {
                    val here = holder.locationOverlay?.myLocation
                    val target = here ?: focus?.let { GeoPoint(it.latitude, it.longitude) } ?: FallbackCenter
                    holder.view.controller.animateTo(target, maxOf(holder.view.zoomLevelDouble, 15.0), 500L)
                })
                .semantics { contentDescription = "Show my location" },
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Filled.MyLocation, null, Modifier.size(20.dp), tint = Brand.info)
        }
    }
}

private fun createMapView(context: Context): MapView {
    Configuration.getInstance().apply {
        load(context, context.getSharedPreferences("osmdroid", Context.MODE_PRIVATE))
        userAgentValue = context.packageName
    }
    return MapView(context).apply {
        setTileSource(TileSourceFactory.MAPNIK)
        setMultiTouchControls(true)
        zoomController.setVisibility(CustomZoomButtonsController.Visibility.NEVER)
        isTilesScaledToDpi = true
        minZoomLevel = 4.0
        controller.setZoom(DefaultZoom)
        controller.setCenter(FallbackCenter)
    }
}

/** Adds the blue "you are here" dot once location permission is granted. */
private fun ensureLocationOverlay(holder: MapHolder) {
    if (holder.locationOverlay != null || !Geo.hasPermission()) return
    val overlay = MyLocationNewOverlay(GpsMyLocationProvider(holder.view.context), holder.view)
    overlay.enableMyLocation()
    holder.view.overlays.add(overlay)
    holder.locationOverlay = overlay
}

/** A round pin in the trip status colour with a white ring and a small tail, drawn once per marker. */
private fun pinDrawable(context: Context, color: Int): BitmapDrawable {
    val density = context.resources.displayMetrics.density
    val size = (30 * density).toInt()
    val tail = (8 * density).toInt()
    val bitmap = Bitmap.createBitmap(size, size + tail, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    val radius = size / 2f
    // Tail.
    paint.color = color
    val path = android.graphics.Path().apply {
        moveTo(radius - 6 * density, radius + 8 * density)
        lineTo(radius, (size + tail).toFloat())
        lineTo(radius + 6 * density, radius + 8 * density)
        close()
    }
    canvas.drawPath(path, paint)
    // Ring and body.
    paint.color = android.graphics.Color.WHITE
    canvas.drawCircle(radius, radius, radius, paint)
    paint.color = color
    canvas.drawCircle(radius, radius, radius - 3 * density, paint)
    // Centre dot.
    paint.color = android.graphics.Color.WHITE
    canvas.drawCircle(radius, radius, 4.5f * density, paint)
    return BitmapDrawable(context.resources, bitmap)
}
