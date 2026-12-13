plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "com.xchat.xchat"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "com.xchat.xchat"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // The 1.1.0 build shipped as split-per-ABI APKs, so installed copies
        // carry versionCodes 1002 (armeabi-v7a), 2002 (arm64-v8a) or 4002
        // (x86_64). The universal APK must beat all of them or Android
        // refuses it as a downgrade, hence the 4000 offset on top of the
        // pubspec build number. Keep the offset in future releases.
        versionCode = 4000 + (flutter.versionCode ?: 1)
        versionName = flutter.versionName

        // Universal APK: ship every ABI Flutter + TDLib support so the same
        // file installs on 32-bit and 64-bit phones alike. The arm64-only
        // split APK would not install/open on armeabi-v7a devices.
        ndk {
            abiFilters += listOf("armeabi-v7a", "arm64-v8a", "x86_64")
        }
    }

    packaging {
        jniLibs {
            // Extract native libs at install time (matches
            // extractNativeLibs=true in the manifest): maximum
            // compatibility on older/budget devices that struggle loading
            // .so files straight out of the APK.
            useLegacyPackaging = true
        }
    }

    buildTypes {
        release {
            // TODO: Add your own signing config for the release build.
            // Signing with the debug keys for now, so `flutter run --release` works.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
