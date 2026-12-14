package com.urbroute.captain.ui.theme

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
import com.urbroute.captain.R
import com.urbroute.captain.data.model.TripStatus

/** Brand palette, same values as iOS `Brand`. Colours follow light and dark mode. */
@Immutable
data class BrandColors(
    val yellow: Color = Color(0xFFFBB040),
    val onYellow: Color = Color(0xFF000022),
    val ink: Color,
    val slate: Color,
    val canvas: Color,
    val surface: Color,
    val border: Color,
    val muted: Color,
    val success: Color = Color(0xFF16CB6A),
    val danger: Color = Color(0xFFF05252),
    val info: Color = Color(0xFF0363D2),
    val warning: Color = Color(0xFFFFB020),
    val isDark: Boolean,
)

val LightBrand = BrandColors(
    ink = Color(0xFF000022), slate = Color(0xFF334155), canvas = Color(0xFFF4F5F8),
    surface = Color(0xFFFFFFFF), border = Color(0xFFEDF0F4), muted = Color(0xFF64748B), isDark = false,
)

val DarkBrand = BrandColors(
    ink = Color(0xFFF2F2F7), slate = Color(0xFFCBD5E1), canvas = Color(0xFF000000),
    surface = Color(0xFF1C1C1E), border = Color(0xFF2C2C2E), muted = Color(0xFF94A3B8), isDark = true,
)

val LocalBrand = staticCompositionLocalOf { LightBrand }

/** Shortcut: `Brand.yellow` inside composables. */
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
    val card = 16.dp
    val control = 12.dp
}

val Poppins = FontFamily(
    Font(R.font.poppins_regular, FontWeight.Normal),
    Font(R.font.poppins_medium, FontWeight.Medium),
    Font(R.font.poppins_semibold, FontWeight.SemiBold),
    Font(R.font.poppins_bold, FontWeight.Bold),
)

/** Poppins text styles by size, like iOS `AppFont.semibold(16)`. */
object AppFont {
    fun regular(size: Int) = TextStyle(fontFamily = Poppins, fontWeight = FontWeight.Normal, fontSize = size.sp)
    fun medium(size: Int) = TextStyle(fontFamily = Poppins, fontWeight = FontWeight.Medium, fontSize = size.sp)
    fun semibold(size: Int) = TextStyle(fontFamily = Poppins, fontWeight = FontWeight.SemiBold, fontSize = size.sp)
    fun bold(size: Int) = TextStyle(fontFamily = Poppins, fontWeight = FontWeight.Bold, fontSize = size.sp)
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
            primary = brand.yellow, onPrimary = brand.onYellow, background = brand.canvas, onBackground = brand.ink,
            surface = brand.surface, onSurface = brand.ink, surfaceVariant = brand.surface, onSurfaceVariant = brand.muted,
            outline = brand.border, error = brand.danger, secondary = brand.info,
        )
    } else {
        lightColorScheme(
            primary = brand.yellow, onPrimary = brand.onYellow, background = brand.canvas, onBackground = brand.ink,
            surface = brand.surface, onSurface = brand.ink, surfaceVariant = brand.surface, onSurfaceVariant = brand.muted,
            outline = brand.border, error = brand.danger, secondary = brand.info,
        )
    }
    val base = Typography()
    val typography = Typography(
        displayLarge = base.displayLarge.copy(fontFamily = Poppins),
        headlineLarge = base.headlineLarge.copy(fontFamily = Poppins),
        headlineMedium = base.headlineMedium.copy(fontFamily = Poppins),
        titleLarge = base.titleLarge.copy(fontFamily = Poppins, fontWeight = FontWeight.SemiBold),
        titleMedium = base.titleMedium.copy(fontFamily = Poppins, fontWeight = FontWeight.SemiBold),
        bodyLarge = base.bodyLarge.copy(fontFamily = Poppins),
        bodyMedium = base.bodyMedium.copy(fontFamily = Poppins),
        bodySmall = base.bodySmall.copy(fontFamily = Poppins),
        labelLarge = base.labelLarge.copy(fontFamily = Poppins, fontWeight = FontWeight.SemiBold),
        labelMedium = base.labelMedium.copy(fontFamily = Poppins),
        labelSmall = base.labelSmall.copy(fontFamily = Poppins),
    )
    CompositionLocalProvider(LocalBrand provides brand) {
        MaterialTheme(colorScheme = scheme, typography = typography, content = content)
    }
}
