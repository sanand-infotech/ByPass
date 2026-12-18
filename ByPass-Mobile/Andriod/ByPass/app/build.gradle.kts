import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Push (FCM) needs app/google-services.json from the Firebase console (not committed). Without it the app
// still builds and runs; push registration is skipped at runtime.
if (file("google-services.json").exists()) {
    apply(plugin = "com.google.gms.google-services")
} else {
    logger.warn(
        "w: PUSH NOTIFICATIONS ARE OFF in this build: app/google-services.json is missing. Download it from Firebase " +
            "project for package com.sanand.bypass (the trips_notifications function must send through the same project).",
    )
}

// Environment settings live in env.properties (and can be overridden in local.properties), both git-ignored.
val envProps = Properties().apply {
    val envFile = rootProject.file("env.properties")
    if (envFile.exists()) envFile.inputStream().use { load(it) }
    val localFile = rootProject.file("local.properties")
    if (localFile.exists()) localFile.inputStream().use { load(it) }
}
fun secret(key: String, default: String = ""): String =
    (envProps.getProperty(key) ?: default).trim().replace("\"", "\\\"")

android {
    namespace = "com.sanand.bypass"
    compileSdk {
        version = release(37) {
            minorApiLevel = 1
        }
    }

    defaultConfig {
        applicationId = "com.sanand.bypass"
        minSdk = 26
        targetSdk = 37
        versionCode = 1
        versionName = "1.0.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "PORTAL_BASE_URL", "\"${secret("portal.baseUrl")}\"")
        buildConfigField("String", "PORTAL_API_KEY", "\"${secret("portal.apiKey")}\"")
        buildConfigField("String", "PORTAL_API_PREFIX", "\"${secret("portal.apiPrefix", "/api/v1")}\"")
        buildConfigField("String", "SUPABASE_URL", "\"${secret("supabase.url")}\"")
        buildConfigField("String", "SUPABASE_ANON_KEY", "\"${secret("supabase.anonKey")}\"")
        buildConfigField("String", "BACKEND_API_URL", "\"${secret("backend.url")}\"")
        // Store-review features. The Google button appears only when configured (see env.properties.example).
        // Android signs in with Google only; Apple sign-in is iOS only.
        buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"${secret("auth.googleWebClientId")}\"")
        buildConfigField("boolean", "DEMO_MODE", secret("app.demoEnabled", "true").toBoolean().toString())
        buildConfigField("String", "PRIVACY_URL", "\"${secret("links.privacyUrl")}\"")
        buildConfigField("String", "TERMS_URL", "\"${secret("links.termsUrl")}\"")
        buildConfigField("String", "HELP_URL", "\"${secret("links.helpUrl")}\"")
        buildConfigField("String", "SUPPORT_EMAIL", "\"${secret("links.supportEmail")}\"")
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    buildTypes {
        release {
            proguardFiles("proguard-rules.pro")
            optimization {
                enable = true
                packageScope = setOf("androidx.**", "kotlin.**", "kotlinx.**")
            }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    // UPI QR codes on the pilot's Collect screen.
    implementation(libs.zxing.core)
    implementation(libs.androidx.core.splashscreen)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.foundation)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.kotlinx.serialization.json)

    implementation(platform(libs.supabase.bom))
    implementation(libs.supabase.auth)
    implementation(libs.supabase.postgrest)
    implementation(libs.supabase.storage)
    implementation(libs.supabase.functions)
    implementation(libs.ktor.client.okhttp)

    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.messaging)

    // Sign in with Google (Credential Manager). Supabase verifies the Google ID token.
    implementation(libs.androidx.credentials)
    implementation(libs.androidx.credentials.play.services)
    implementation(libs.googleid)

    implementation(libs.play.services.location)
    implementation(libs.osmdroid)
    implementation(libs.coil.compose)
    implementation(libs.coil.network)

    debugImplementation(libs.androidx.compose.ui.tooling)
    testImplementation(libs.junit)
    androidTestImplementation(libs.androidx.espresso.core)
    androidTestImplementation(libs.androidx.junit)
}
