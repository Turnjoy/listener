plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.devtools.ksp")
}

// Supabase project URL + anon key are injected from local.properties
// (never committed). See documentation/ANDROID_SETUP.md.
val localSecrets: Map<String, String> =
    rootProject.file("local.properties")
        .takeIf { it.exists() }
        ?.readLines()
        ?.mapNotNull { line ->
            val clean = line.substringBefore('#')
            val idx = clean.indexOf('=')
            if (idx > 0) clean.substring(0, idx).trim() to clean.substring(idx + 1).trim() else null
        }
        ?.toMap()
        ?: emptyMap()
val supabaseUrl: String =
    (findProperty("SUPABASE_URL") as String?) ?: localSecrets["SUPABASE_URL"] ?: ""
val supabaseAnonKey: String =
    (findProperty("SUPABASE_ANON_KEY") as String?) ?: localSecrets["SUPABASE_ANON_KEY"] ?: ""

android {
    namespace = "com.notifybridge.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.notifybridge.app"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"

        buildConfigField("String", "SUPABASE_URL", "\"$supabaseUrl\"")
        buildConfigField("String", "SUPABASE_ANON_KEY", "\"$supabaseAnonKey\"")
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures {
        viewBinding = true
        buildConfig = true
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.6")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.constraintlayout:constraintlayout:2.1.4")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    implementation("androidx.room:room-runtime:2.6.1")
    implementation("androidx.room:room-ktx:2.6.1")
    ksp("androidx.room:room-compiler:2.6.1")

    implementation("androidx.work:work-runtime-ktx:2.9.1")

    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.8.1")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
}
