package com.urbroute.captain.ui.components

import androidx.compose.foundation.layout.BoxScope
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.urbroute.captain.CaptainApp
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

/**
 * Pull down to reload, for any screen whose [content] scrolls vertically (verticalScroll or a lazy list).
 * Owns the spinner state, ignores a second pull while one is running, and never crashes the screen:
 * a session expiry is handed to the auth repository (which signs out), other failures just stop the spinner
 * and leave the last data on screen.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PullRefresh(
    onRefresh: suspend () -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    val scope = rememberCoroutineScope()
    var refreshing by remember { mutableStateOf(false) }
    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = {
            if (refreshing) return@PullToRefreshBox
            scope.launch {
                refreshing = true
                try {
                    onRefresh()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    CaptainApp.instance.auth.handleAuthFailure(e)
                } finally {
                    refreshing = false
                }
            }
        },
        modifier = modifier,
        content = content,
    )
}
