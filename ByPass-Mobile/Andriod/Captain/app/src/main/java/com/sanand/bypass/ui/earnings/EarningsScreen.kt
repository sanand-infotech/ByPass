package com.sanand.bypass.ui.earnings

import android.util.Log
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.sanand.bypass.BuildConfig
import com.sanand.bypass.data.payments.EarningsPeriodStatus
import com.sanand.bypass.data.payments.EarningsPeriodSummary
import com.sanand.bypass.data.payments.EarningsSummary
import com.sanand.bypass.data.payments.EarningsSummaryBackend
import com.sanand.bypass.data.payments.moneyText
import com.sanand.bypass.ui.components.CaptainTopBar
import com.sanand.bypass.ui.components.EmptyState
import com.sanand.bypass.ui.components.Hairline
import com.sanand.bypass.ui.components.RouteIllustrationKind
import com.sanand.bypass.ui.components.StatusBadge
import com.sanand.bypass.ui.nav.LocalNavigator
import com.sanand.bypass.ui.theme.AppFont
import com.sanand.bypass.ui.theme.Brand
import com.sanand.bypass.ui.theme.Spacing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private sealed interface EarningsLoad {
    data object Loading : EarningsLoad
    data class Loaded(val summary: EarningsSummary) : EarningsLoad
    data class Failed(val message: String) : EarningsLoad
}

private val CardShape = RoundedCornerShape(18.dp)

/**
 * The driver's approved earnings as totals: total earned, paid and unpaid, then each approved pay period.
 * Only periods the office approved are shown, and never a per-trip amount (`driver_earnings_summary()`).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EarningsScreen(backend: EarningsSummaryBackend = remember { EarningsSummaryBackend.current() }) {
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()

    var state by remember { mutableStateOf<EarningsLoad>(EarningsLoad.Loading) }
    var refreshing by remember { mutableStateOf(false) }

    suspend fun load() {
        state = try {
            EarningsLoad.Loaded(backend.fetch())
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (BuildConfig.DEBUG) Log.w("ByPass", "[earnings] failed", e)
            // Keep what is already on screen when a refresh fails.
            (state as? EarningsLoad.Loaded) ?: EarningsLoad.Failed("We could not load your earnings. Check your connection and try again.")
        }
    }

    LaunchedEffect(backend) { load() }

    Column(Modifier.fillMaxSize().background(Brand.canvas)) {
        CaptainTopBar("Earnings", onBack = { navigator.back() })
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = {
                scope.launch {
                    refreshing = true
                    load()
                    refreshing = false
                }
            },
            modifier = Modifier.fillMaxSize().testTag("earnings-list"),
        ) {
            when (val s = state) {
                EarningsLoad.Loading -> Column(
                    Modifier.fillMaxSize(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(Spacing.m, Alignment.CenterVertically),
                ) {
                    CircularProgressIndicator(color = Brand.primary)
                    Text("Loading earnings…", style = AppFont.regular(14), color = Brand.muted)
                }
                is EarningsLoad.Failed -> Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), contentAlignment = Alignment.Center) {
                    EmptyState(
                        title = "Earnings unavailable",
                        message = s.message,
                        actionTitle = "Try again",
                        onAction = {
                            state = EarningsLoad.Loading
                            scope.launch { load() }
                        },
                        modifier = Modifier.padding(top = 80.dp),
                    )
                }
                is EarningsLoad.Loaded -> if (s.summary.isEmpty) {
                    Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), contentAlignment = Alignment.Center) {
                        EmptyState(
                            title = "No approved earnings yet",
                            message = EMPTY_MESSAGE,
                            illustration = RouteIllustrationKind.Quiet,
                            modifier = Modifier.padding(top = 80.dp).testTag("earnings-empty"),
                        )
                    }
                } else {
                    val bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(start = Spacing.l, end = Spacing.l, top = Spacing.xs, bottom = Spacing.l + bottom),
                        verticalArrangement = Arrangement.spacedBy(Spacing.m),
                    ) {
                        item("total") { TotalsCard(s.summary) }
                        item("periods-header") { ListHeader("Pay periods") }
                        items(s.summary.periods, key = { "period-${it.periodId}" }) { PeriodCard(it) }
                        item("footnote") {
                            Text(
                                "Only pay periods the office has approved are shown. Amounts are totals for each period.",
                                style = AppFont.regular(12),
                                color = Brand.muted,
                                modifier = Modifier.padding(horizontal = Spacing.xs),
                            )
                        }
                    }
                }
            }
        }
    }
}

internal const val EMPTY_MESSAGE = "No approved earnings yet. Your earnings appear here once the office approves them."

@Composable
private fun ListHeader(text: String) {
    Text(text, style = AppFont.semibold(15), color = Brand.ink, modifier = Modifier.padding(top = Spacing.s, start = Spacing.xs))
}

@Composable
private fun TotalsCard(summary: EarningsSummary) {
    val currency = summary.currency
    Column(
        Modifier.fillMaxWidth().background(Brand.surface, CardShape).border(1.dp, Brand.border, CardShape)
            .padding(Spacing.l).testTag("earnings-total"),
        verticalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        SectionTitle("TOTAL EARNED")
        Text(moneyText(summary.totalEarned, currency), style = AppFont.bold(30).tabular(), color = Brand.ink)
        Text(
            "${summary.tripCount} trip${if (summary.tripCount == 1) "" else "s"} in approved pay periods",
            style = AppFont.regular(12),
            color = Brand.muted,
        )
        Hairline()
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
            Amount("Paid", moneyText(summary.totalPaid, currency), Brand.success, Modifier.weight(1f).testTag("earnings-paid"))
            Amount("Unpaid", moneyText(summary.totalUnpaid, currency), Brand.warning, Modifier.weight(1f).testTag("earnings-unpaid"))
        }
        if (summary.hasOtherCurrencies) {
            Text("Totals are in $currency. Periods in other currencies are listed below.", style = AppFont.regular(12), color = Brand.muted)
        }
    }
}

@Composable
private fun Amount(title: String, value: String, color: Color, modifier: Modifier = Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(title, style = AppFont.regular(12), color = Brand.muted)
        Text(value, style = AppFont.semibold(17).tabular(), color = color)
    }
}

@Composable
private fun PeriodCard(period: EarningsPeriodSummary) {
    Column(
        Modifier.fillMaxWidth().background(Brand.surface, RoundedCornerShape(16.dp)).padding(Spacing.m)
            .testTag("earnings-period-${period.periodId}"),
        verticalArrangement = Arrangement.spacedBy(Spacing.s),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.s)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(periodTitle(period), style = AppFont.semibold(15), color = Brand.ink)
                periodRange(period)?.let { Text(it, style = AppFont.regular(12), color = Brand.muted) }
            }
            StatusBadge(period.status.title, statusColor(period.status))
        }
        Text(
            "${period.tripCount} trip${if (period.tripCount == 1) "" else "s"}",
            style = AppFont.regular(12),
            color = Brand.slate,
        )
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Spacing.m)) {
            Amount("Earned", moneyText(period.totalEarned, period.currency), Brand.ink, Modifier.weight(1f))
            Amount("Paid", moneyText(period.totalPaid, period.currency), Brand.success, Modifier.weight(1f))
            Amount("Unpaid", moneyText(period.totalUnpaid, period.currency), Brand.warning, Modifier.weight(1f))
        }
    }
}

@Composable
private fun statusColor(status: EarningsPeriodStatus): Color = when (status) {
    EarningsPeriodStatus.Approved -> Brand.info
    EarningsPeriodStatus.Paid -> Brand.success
    EarningsPeriodStatus.Closed -> Brand.muted
}

/** The period's label, or its date range when it has none. */
private fun periodTitle(period: EarningsPeriodSummary): String =
    period.label.ifEmpty { rangeText(period) ?: "Pay period ${period.periodId}" }

/** The date range under a labelled period; null when the title already is the range. */
private fun periodRange(period: EarningsPeriodSummary): String? =
    if (period.label.isEmpty()) null else rangeText(period)

/** "Dec 7 – Dec 13, 2026". Null without dates. */
private fun rangeText(period: EarningsPeriodSummary): String? {
    val start = period.periodStart
    val end = period.periodEnd
    return when {
        start != null && end != null -> "${EarningsDates.monthDay(start)} – ${EarningsDates.date(end)}"
        start != null -> "From ${EarningsDates.date(start)}"
        end != null -> "Until ${EarningsDates.date(end)}"
        else -> null
    }
}

/** Monospaced digits (iOS `.monospacedDigit()`). */
internal fun androidx.compose.ui.text.TextStyle.tabular() = copy(fontFeatureSettings = "tnum")
