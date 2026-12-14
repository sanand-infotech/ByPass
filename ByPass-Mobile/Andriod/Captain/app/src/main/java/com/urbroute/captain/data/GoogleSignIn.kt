package com.urbroute.captain.data

import android.content.Context
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential

/**
 * Asks Android's Credential Manager for a Google ID token (the system account sheet, no browser).
 * [context] must be an Activity context, so the sheet can show.
 */
object GoogleSignIn {
    class Token(val idToken: String, val rawNonce: String)

    suspend fun requestIdToken(context: Context, webClientId: String): Token {
        val rawNonce = SocialSignIn.newNonce()
        val option = GetGoogleIdOption.Builder()
            .setFilterByAuthorizedAccounts(false)
            .setServerClientId(webClientId)
            .setNonce(SocialSignIn.hash(rawNonce))
            .setAutoSelectEnabled(false)
            .build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        val credential = CredentialManager.create(context).getCredential(context, request).credential
        if (credential !is CustomCredential || credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            throw IllegalStateException("Google returned an unexpected credential type")
        }
        return Token(GoogleIdTokenCredential.createFrom(credential.data).idToken, rawNonce)
    }
}
