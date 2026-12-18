package com.sanand.bypass.ui.theme

import android.content.Context
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sanand.bypass.R
import com.sanand.bypass.data.model.TripStatus

/**
 * Brand palette (2026 redesign, inspired by apple.com). Colours follow light and dark mode.
 *
 * - `primary` is the one action colour: buttons, selection, focus, links.
 * - `yellow` is only for the trip in motion: pickup marker, pickup code, live step.
 */
@Immutable
data class BrandColors(
    val primary: Color,
    val onPrimary: Color = Color(0xFFFFFFFF),
    val yellow: Color,
    val onYellow: Color = Color(0xFF1D1D1F),
    val ink: Color,
    val slate: Color,
    val canvas: Color,
    val surface: Color,
    val border: Color,
    val muted: Color,
    val success: Color,
    val danger: Color,
    val info: Color,
    val warning: Color,
    val isDark: Boolean,
)

val LightBrand = BrandColors(
    primary = Color(0xFF0071E3), yellow = Color(0xFFFFCC00),
    ink = Color(0xFF1D1D1F), slate = Color(0xFF424245), canvas = Color(0xFFF5F5F7),
    surface = Color(0xFFFFFFFF), border = Color(0xFFE5E5EA), muted = Color(0xFF6E6E73),
    success = Color(0xFF248A3D), danger = Color(0xFFD70015), info = Color(0xFF0066CC), warning = Color(0xFFB25000),
    isDark = false,
)

val DarkBrand = BrandColors(
    primary = Color(0xFF0A84FF), yellow = Color(0xFFFFD60A),
    ink = Color(0xFFF5F5F7), slate = Color(0xFFD1D1D6), canvas = Color(0xFF000000),
    surface = Color(0xFF1C1C1E), border = Color(0xFF2C2C2E), muted = Color(0xFFA1A1A6),
    success = Color(0xFF30D158), danger = Color(0xFFFF6961), info = Color(0xFF2997FF), warning = Color(0xFFFFB340),
    isDark = true,
)

val LocalBrand = staticCompositionLocalOf { LightBrand }

/** Shortcut: `Brand.primary` inside composables. */
val Brand: BrandColors @Composable get() = LocalBrand.current

/** Spacing and corner radii, same as iOS. */
object Spacing {
    val xs = 4.dp
    val s = 8.dp
    val m = 12.dp
    val l = 16.dp
    val xl = 24.dp
}

object Radius {
    val card = 22.dp
    val control = 14.dp
    /** Buttons are pills: half of any height. */
    val pill = 999.dp
}

/** Inter (SIL Open Font License, see third_party/inter/LICENSE.txt). */
val Inter = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
    Font(R.font.inter_bold, FontWeight.Bold),
)

/** Slightly tight tracking, more so for big text, like Apple's type. */
private fun tracking(size: Int) = if (size >= 20) (-0.02 * size).sp else (-0.01 * size).sp

/** Inter text styles by size, like iOS `AppFont.semibold(16)`. */
object AppFont {
    fun regular(size: Int) = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Normal, fontSize = size.sp, letterSpacing = tracking(size))
    fun medium(size: Int) = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Medium, fontSize = size.sp, letterSpacing = tracking(size))
    fun semibold(size: Int) = TextStyle(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontSize = size.sp, letterSpacing = tracking(size))
    fun bold(size: Int) = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Bold, fontSize = size.sp, letterSpacing = tracking(size))
}

/** Status colours, same mapping as iOS `TripStatus.color`. */
fun TripStatus.color(brand: BrandColors): Color = when (this) {
    TripStatus.Completed, TripStatus.DroppedOff -> brand.success
    TripStatus.Cancelled -> brand.danger
    TripStatus.Pending -> brand.warning
    else -> brand.info
}

/** Appearance choice from Settings: follow the system, or force light or dark. */
enum class AppearanceMode(val title: String) {
    System("System"), Light("Light"), Dark("Dark");

    companion object {
        private const val PREFS = "settings"
        private const val KEY = "appearance"

        /** Observable current choice; MainActivity applies it. */
        var current by mutableStateOf(System)
            private set

        fun load(context: Context) {
            val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
            current = entries.firstOrNull { it.name == raw } ?: System
        }

        fun save(context: Context, mode: AppearanceMode) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, mode.name).apply()
            current = mode
        }
    }
}

@Composable
fun CaptainTheme(content: @Composable () -> Unit) {
    val dark = when (AppearanceMode.current) {
        AppearanceMode.System -> isSystemInDarkTheme()
        AppearanceMode.Light -> false
        AppearanceMode.Dark -> true
    }
    val brand = if (dark) DarkBrand else LightBrand
    val scheme = if (dark) {
        darkColorScheme(
            primary = brand.primary, onPrimary = brand.onPrimary, background = brand.canvas, onBackground = brand.ink,
            surface = brand.surface, onSurface = brand.ink, surfaceVariant = brand.surface, onSurfaceVariant = brand.muted,
            outline = brand.border, error = brand.danger, secondary = brand.info,
        )
    } else {
        lightColorScheme(
            primary = brand.primary, onPrimary = brand.onPrimary, background = brand.canvas, onBackground = brand.ink,
            surface = brand.surface, onSurface = brand.ink, surfaceVariant = brand.surface, onSurfaceVariant = brand.muted,
            outline = brand.border, error = brand.danger, secondary = brand.info,
        )
    }
    val base = Typography()
    val typography = Typography(
        displayLarge = base.displayLarge.copy(fontFamily = Inter),
        headlineLarge = base.headlineLarge.copy(fontFamily = Inter),
        headlineMedium = base.headlineMedium.copy(fontFamily = Inter),
        titleLarge = base.titleLarge.copy(fontFamily = Inter, fontWeight = FontWeight.SemiBold),
        titleMedium = base.titleMedium.copy(fontFamily = Inter, fontWeight = FontWeight.SemiBold),
        bodyLarge = base.bodyLarge.copy(fontFamily = Inter),
        bodyMedium = base.bodyMedium.copy(fontFamily = Inter),
        bodySmall = base.bodySmall.copy(fontFamily = Inter),
        labelLarge = base.labelLarge.copy(fontFamily = Inter, fontWeight = FontWeight.SemiBold),
        labelMedium = base.labelMedium.copy(fontFamily = Inter),
        labelSmall = base.labelSmall.copy(fontFamily = Inter),
    )
    CompositionLocalProvider(LocalBrand provides brand) {
        MaterialTheme(colorScheme = scheme, typography = typography, content = content)
    }
}
