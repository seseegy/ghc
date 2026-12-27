plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

/** Kunci tetap dari rahasia repo. Tanpa itu dipakai kunci uji, dan APK-nya tidak bisa memperbarui yang resmi. */
val kunciRilis = file(System.getenv("GRIPHUB_KEYSTORE") ?: "tidak-ada")

android {
    namespace = "id.griphub.code"
    compileSdk = flutter.compileSdkVersion
    // Sudah terpasang di mesin GitHub, jadi tidak ada yang diunduh.
    ndkVersion = "29.0.14206865"

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "id.griphub.code"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    androidResources {
        localeFilters += listOf("in", "en")
    }

    packaging {
        // Hanya dibaca pustaka refleksi dan debugger Kotlin, yang tidak ada di app ini.
        resources.excludes += listOf("kotlin/**", "META-INF/*.version", "META-INF/**/*.kotlin_module", "META-INF/com/android/build/**", "DebugProbesKt.bin", "kotlin-tooling-metadata.json")
    }

    signingConfigs {
        if (kunciRilis.isFile) create("rilis") {
            storeFile = kunciRilis
            storeType = "PKCS12"
            storePassword = System.getenv("GRIPHUB_KEYSTORE_SANDI")
            keyAlias = System.getenv("GRIPHUB_KEYSTORE_NAMA") ?: "griphub"
            keyPassword = System.getenv("GRIPHUB_KEYSTORE_SANDI")
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName(if (kunciRilis.isFile) "rilis" else "debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

dependencies {
    // Membaca dan menggambar kode QR, tanpa layanan Google. Lisensinya ada di huruf/ZXing-Apache-2.0.txt.
    implementation("com.google.zxing:core:3.5.4")
}

flutter {
    source = "../.."
}
