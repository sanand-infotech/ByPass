package com.sanand.bypass.ui.mobility

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.DirectionsCar
import androidx.compose.material.icons.outlined.LocationCity
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.Hail
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.sanand.bypass.ByPassApp
import com.sanand.bypass.data.api.PortalApiException
import com.sanand.bypass.data.api.PortalApiFunctions
import com.sanand.bypass.data.mobility.AppMode
import com.sanand.bypass.data.mobility.City
import com.sanand.bypass.data.mobility.IndianMobile
import com.sanand.bypass.data.mobility.MobilityRole
import com.sanand.bypass.data.mobility.OnboardingDraft
import com.sanand.bypass.data.mobility.OnboardingRules
import com.sanand.bypass.ui.account.ErrorText
import com.sanand.bypass.ui.components.PrimaryButton
import com.sanand.bypass.ui.components.appear
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private enum class Step { About, Emergency, Roles }

/**
 * First sign-in with Google: who you are (name, mobile, city), an emergency contact, then Passenger
 * and/or Pilot. Nothing is saved until the last step, which creates the account in one call.
 */
@Composable
fun OnboardingScreen(suggestedName: String?, email: String?, fromOrganization: Boolean = false) {
    val auth = ByPassApp.instance.auth
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current

    var step by rememberSaveable { mutableIntStateOf(0) }
    var name by rememberSaveable { mutableStateOf(suggestedName.orEmpty()) }
    var mobile by rememberSaveable { mutableStateOf("") }
    var cityId by rememberSaveable { mutableStateOf<Long?>(null) }
    var emergencyName by rememberSaveable { mutableStateOf("") }
    var emergencyPhone by rememberSaveable { mutableStateOf("") }
    var passenger by rememberSaveable { mutableStateOf(true) }
    var pilot by rememberSaveable { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }

    var cities by remember { mutableStateOf<List<City>?>(null) }
    var citiesError by remember { mutableStateOf<String?>(null) }
    var citiesAttempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(citiesAttempt) {
        citiesError = null
        try {
            val list = PortalApiFunctions.getMobilityCities()
            cities = list
            if (cityId == null && list.size == 1) cityId = list.first().id
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (auth.handleAuthFailure(e)) return@LaunchedEffect
            citiesError = (e as? PortalApiException)?.message ?: "We couldn't load the cities. Check your connection."
        }
    }

    val current = Step.entries[step]
    fun draft() = OnboardingDraft(
        name = name,
        mobile = mobile,
        cityId = cityId,
        emergencyName = emergencyName,
        emergencyPhone = emergencyPhone,
        roles = buildSet {
            if (passenger) add(MobilityRole.Passenger)
            if (pilot) add(MobilityRole.Pilot)
        },
    )

    /** Checks only the fields on [s], so each step can move on by itself. */
    fun stepProblem(s: Step): String? = when (s) {
        Step.About -> OnboardingRules.about(name, mobile, cityId)
        Step.Emergency -> OnboardingRules.emergency(mobile, emergencyName, emergencyPhone)
        Step.Roles -> OnboardingRules.problem(draft())
    }

    fun next() {
        focus.clearFocus()
        val problem = stepProblem(current)
        if (problem != null) {
            error = problem
            return
        }
        error = null
        if (current != Step.Roles) {
            step += 1
            return
        }
        saving = true
        scope.launch {
            try {
                auth.completeOnboarding(draft())
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (!auth.handleAuthFailure(e)) {
                    error = (e as? PortalApiException)?.message ?: "We couldn't create your account. Please try again."
                }
            } finally {
                saving = false
            }
        }
    }

    fun back() {
        error = null
        if (step > 0) step -= 1
    }

    BackHandler(enabled = step > 0 && !saving) { back() }

    Box(Modifier.fillMaxSize().background(Brand.canvas)) {
        Column(
            Modifier
                .fillMaxSize()
                .systemBarsPadding()
                .imePadding(),
        ) {
            // Top bar: back (or "Use another account" on the first step) and progress.
            Row(
                Modifier.fillMaxWidth().padding(horizontal = Spacing.s, vertical = Spacing.xs),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (step > 0) {
                    IconButton(onClick = ::back, enabled = !saving, modifier = Modifier.testTag("onboarding-back")) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back", tint = Brand.ink)
                    }
                } else {
                    TextButton(
                        onClick = {
                            scope.launch { if (fromOrganization) auth.switchMode(AppMode.Organization) else auth.signOut() }
                        },
                        enabled = !saving,
                        modifier = Modifier.testTag("onboarding-sign-out"),
                    ) {
                        Text(if (fromOrganization) "Cancel" else "Use another account", style = AppFont.medium(14), color = Brand.muted)
                    }
                }
                Spacer(Modifier.weight(1f))
                Text("Step ${step + 1} of ${Step.entries.size}", style = AppFont.medium(13), color = Brand.muted, modifier = Modifier.padding(end = Spacing.m))
            }
            ProgressBar(fraction = (step + 1f) / Step.entries.size)

            Column(
                Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = Spacing.xl),
            ) {
                AnimatedContent(
                    targetState = current,
                    transitionSpec = {
                        val forward = targetState.ordinal > initialState.ordinal
                        (slideInHorizontally { if (forward) it / 4 else -it / 4 } + fadeIn()) togetherWith
                            (slideOutHorizontally { if (forward) -it / 4 else it / 4 } + fadeOut())
                    },
                    label = "onboarding-step",
                ) { s ->
                    Column(verticalArrangement = Arrangement.spacedBy(Spacing.s)) {
                        when (s) {
                            Step.About -> AboutStep(
                                email = email,
                                name = name, onName = { name = it; error = null },
                                mobile = mobile, onMobile = { mobile = it; error = null },
                                cities = cities, citiesError = citiesError, onRetryCities = { citiesAttempt += 1 },
                                cityId = cityId, onCity = { cityId = it; error = null },
                            )
                            Step.Emergency -> EmergencyStep(
                                name = emergencyName, onName = { emergencyName = it; error = null },
                                phone = emergencyPhone, onPhone = { emergencyPhone = it; error = null },
                            )
                            Step.Roles -> RolesStep(
                                passenger = passenger, onPassenger = { passenger = !passenger; error = null },
                                pilot = pilot, onPilot = { pilot = !pilot; error = null },
                            )
                        }
                    }
                }
            }

            Column(
                Modifier.fillMaxWidth().padding(horizontal = Spacing.xl, vertical = Spacing.l),
                verticalArrangement = Arrangement.spacedBy(Spacing.s),
            ) {
                ErrorText(error, Modifier.testTag("onboarding-error"))
                PrimaryButton(
                    if (current == Step.Roles) "Create account" else "Continue",
                    ::next,
                    busy = saving,
                    enabled = current != Step.About || cities != null,
                    modifier = Modifier.testTag("onboarding-next"),
                )
                if (current == Step.Emergency && emergencyName.isBlank() && emergencyPhone.isBlank()) {
                    TextButton(
                        onClick = { error = null; step += 1 },
                        modifier = Modifier.fillMaxWidth().testTag("onboarding-skip-emergency"),
                    ) {
                        Text("Add later", style = AppFont.semibold(15), color = Brand.muted)
                    }
                }
            }
        }
    }
}

@Composable
private fun ProgressBar(fraction: Float) {
    Box(
        Modifier
            .padding(horizontal = Spacing.xl)
            .fillMaxWidth()
            .height(4.dp)
            .clip(RoundedCornerShape(2.dp))
            .background(Brand.border),
    ) {
        Box(
            Modifier
                .fillMaxWidth(fraction)
                .height(4.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(Brand.primary),
        )
    }
}

@Composable
private fun StepHeader(title: String, subtitle: String) {
    Text(
        title,
        style = AppFont.bold(28),
        color = Brand.ink,
        modifier = Modifier.padding(top = Spacing.xl).appear().semantics { heading() },
    )
    Text(subtitle, style = AppFont.regular(15), color = Brand.muted, modifier = Modifier.padding(bottom = Spacing.m).appear(40))
}

@Composable
private fun AboutStep(
    email: String?,
    name: String, onName: (String) -> Unit,
    mobile: String, onMobile: (String) -> Unit,
    cities: List<City>?, citiesError: String?, onRetryCities: () -> Unit,
    cityId: Long?, onCity: (Long) -> Unit,
) {
    StepHeader(
        "Welcome to ByPass",
        if (email != null) "You're signed in as $email. Tell us a little about yourself." else "Tell us a little about yourself.",
    )
    FieldTitle("Full name")
    MobilityField(name, { if (it.length <= OnboardingRules.NAME_MAX) onName(it) }, "As on your ID", leading = Icons.Outlined.Person, modifier = Modifier.testTag("onboarding-name"))
    FieldTitle("Mobile number", Modifier.padding(top = Spacing.s))
    MobilityField(
        mobile,
        { v -> onMobile(v.filter { it.isDigit() || it == ' ' }.take(12)) },
        "98765 43210",
        leading = Icons.Outlined.Phone,
        prefix = "+91",
        keyboardType = KeyboardType.Phone,
        modifier = Modifier.testTag("onboarding-mobile"),
    )
    Text(
        "Used for your trips and your account.",
        style = AppFont.regular(12), color = Brand.muted, modifier = Modifier.padding(start = Spacing.xs),
    )
    FieldTitle("City", Modifier.padding(top = Spacing.m))
    when {
        cities == null && citiesError == null -> Row(
            Modifier.fillMaxWidth().padding(Spacing.l),
            horizontalArrangement = Arrangement.Center,
        ) { CircularProgressIndicator(Modifier.size(24.dp), color = Brand.primary, strokeWidth = 2.dp) }
        cities == null -> Column(verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
            ErrorText(citiesError)
            TextButton(onClick = onRetryCities, modifier = Modifier.testTag("onboarding-cities-retry")) {
                Text("Try again", style = AppFont.semibold(15), color = Brand.info)
            }
        }
        cities.isEmpty() -> Text(
            "ByPass isn't open for sign-ups in any city yet. Please check back soon.",
            style = AppFont.regular(14), color = Brand.muted,
        )
        else -> cities.forEach { city ->
            ChoiceCard(
                title = city.name,
                subtitle = city.state,
                selected = city.id == cityId,
                onClick = { onCity(city.id) },
                icon = Icons.Outlined.LocationCity,
                modifier = Modifier.testTag("onboarding-city-${city.id}"),
            )
        }
    }
}

@Composable
private fun EmergencyStep(name: String, onName: (String) -> Unit, phone: String, onPhone: (String) -> Unit) {
    StepHeader(
        "Emergency contact",
        "Someone we can call if something goes wrong on a trip. We only use it in an emergency.",
    )
    FieldTitle("Name")
    MobilityField(name, { if (it.length <= 120) onName(it) }, "e.g. Priya Shah", leading = Icons.Outlined.Shield, modifier = Modifier.testTag("onboarding-emergency-name"))
    FieldTitle("Mobile number", Modifier.padding(top = Spacing.s))
    MobilityField(
        phone,
        { v -> onPhone(v.filter { it.isDigit() || it == ' ' }.take(12)) },
        "98765 43210",
        leading = Icons.Outlined.Phone,
        prefix = "+91",
        keyboardType = KeyboardType.Phone,
        modifier = Modifier.testTag("onboarding-emergency-phone"),
    )
    if (phone.isNotBlank() && IndianMobile.normalize(phone) == null && phone.count { it.isDigit() } >= 10) {
        ErrorText("Enter a 10-digit Indian mobile number.")
    }
}

@Composable
private fun RolesStep(passenger: Boolean, onPassenger: () -> Unit, pilot: Boolean, onPilot: () -> Unit) {
    StepHeader("How will you use ByPass?", "Choose one or both. You can add the other later from your account.")
    ChoiceCard(
        title = "Passenger",
        subtitle = "Book shared rides and quick rides, and send parcels.",
        selected = passenger,
        onClick = onPassenger,
        icon = Icons.Outlined.Hail,
        multiSelect = true,
        modifier = Modifier.testTag("onboarding-role-passenger"),
    )
    ChoiceCard(
        title = "Pilot",
        subtitle = "Drive your own vehicle: offer seats on your route, take quick rides and deliver parcels.",
        selected = pilot,
        onClick = onPilot,
        icon = Icons.Outlined.DirectionsCar,
        multiSelect = true,
        modifier = Modifier.testTag("onboarding-role-pilot"),
    )
    if (pilot) {
        Text(
            "Pilots add their driving licence, vehicle and documents next. ByPass checks them before you can take trips.",
            style = AppFont.regular(13), color = Brand.muted, modifier = Modifier.padding(top = Spacing.xs, start = Spacing.xs),
        )
    }
}
