import java.util.Properties

// Facebook login settings live in android/facebook.properties, which is not in git
// (copy facebook.properties.example). Without it the app builds with Facebook login switched off.
val fbProps = Properties().apply {
  val f = rootProject.file("facebook.properties")
  if (f.exists()) f.inputStream().use { load(it) }
}
val fbAppId: String = fbProps.getProperty("fb.appId", "").trim()
val fbClientToken: String = fbProps.getProperty("fb.clientToken", "").trim()
val fbPermissions: String = fbProps.getProperty(
  "fb.permissions",
  "public_profile,pages_show_list,pages_read_engagement,pages_manage_posts,pages_read_user_content",
).trim()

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
    versionCode = 14
    versionName = "0.7.1"

    // The web app this shell loads. The JS bridge is only given to pages on these origins.
    buildConfigField("String", "WEB_URL", "\"https://nexora-live-app.web.app/\"")
    buildConfigField(
      "String[]", "TRUSTED_ORIGINS",
      "{\"https://nexora-live-app.web.app\", \"https://nexora-live-app.firebaseapp.com\"}",
    )

    buildConfigField("String", "FB_APP_ID", "\"$fbAppId\"")
    buildConfigField("String", "FB_CLIENT_TOKEN", "\"$fbClientToken\"")
    buildConfigField("String", "FB_PERMISSIONS", "\"$fbPermissions\"")
    manifestPlaceholders["fbScheme"] = if (fbAppId.isEmpty()) "fbnotset" else "fb$fbAppId"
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
  implementation("com.facebook.android:facebook-login:19.0.1")
  implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
}
