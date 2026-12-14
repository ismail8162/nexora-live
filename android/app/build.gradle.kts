plugins {
  id("com.android.application")
}

android {
  namespace = "com.nexora.live"
  compileSdk = 36

  defaultConfig {
    applicationId = "com.nexora.live"
    minSdk = 24
    targetSdk = 35
    versionCode = 1
    versionName = "0.1.0"

    // The web app this shell loads. The JS bridge is only given to pages on these origins.
    buildConfigField("String", "WEB_URL", "\"https://nexora-live-app.web.app/\"")
    buildConfigField(
      "String[]", "TRUSTED_ORIGINS",
      "{\"https://nexora-live-app.web.app\", \"https://nexora-live-app.firebaseapp.com\"}",
    )
  }

  buildTypes {
    release {
      isMinifyEnabled = false
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
      // Phase 1 test builds are signed with the debug key. A private release keystore comes later
      // and must never be committed (see .gitignore).
      signingConfig = signingConfigs.getByName("debug")
    }
  }

  buildFeatures {
    buildConfig = true
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }
}

kotlin {
  jvmToolchain(17)
}

dependencies {
  implementation("com.github.pedroSG94.RootEncoder:library:2.8.2")
}
