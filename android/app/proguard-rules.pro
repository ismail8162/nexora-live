# Keep the methods the web app calls through the JavaScript bridge.
-keepclassmembers class com.nexora.live.WebBridge {
  @android.webkit.JavascriptInterface <methods>;
}
