package com.nexora.live

import android.app.Activity
import android.content.Intent
import android.os.Handler
import android.os.Looper
import com.facebook.CallbackManager
import com.facebook.FacebookCallback
import com.facebook.FacebookException
import com.facebook.FacebookSdk
import com.facebook.login.LoginManager
import com.facebook.login.LoginResult
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors

/**
 * "Connect Facebook" and one-tap Go Live, without a stream key.
 *
 * The user logs in once with Facebook (Facebook app or a browser tab, never inside our WebView),
 * picks a Page, and from then on Go Live asks Facebook for a new live video
 * (POST /{page}/live_videos?status=LIVE_NOW) and streams to the RTMPS address it returns.
 * Stop ends that live video on Facebook.
 *
 * Tokens stay on this phone, encrypted (same Keystore key as the stream key). They are never
 * sent to the web page, never logged and only ever sent to graph.facebook.com. The web page only
 * sees names and ids.
 */
class FacebookConnect(
  private val activity: Activity,
  private val onChange: () -> Unit,
  private val onToast: (text: String, isError: Boolean) -> Unit,
) {
  data class Target(val id: String, val name: String, val kind: String, val token: String)

  /** False when this build has no Facebook App ID (see android/facebook.properties.example). */
  val available = BuildConfig.FB_APP_ID.isNotEmpty()

  private val store = SecureKeyStore(activity, entry = "facebook")
  private val main = Handler(Looper.getMainLooper())
  private val worker = Executors.newSingleThreadExecutor()
  private var callbackManager: CallbackManager? = null
  private var sdkReady = false

  private var userName = ""
  private var userToken = ""
  private var targets: List<Target> = emptyList()
  private var selectedId = ""

  /** Logging in or loading Pages. */
  var working = false
    private set
  /** Between Go Live and the stream starting to connect. */
  var starting = false
    private set
  /** The Facebook live video we are streaming to, ended when the stream stops. */
  private var liveId: String? = null
  private var liveToken = ""

  /** A comment on the live video, for the comments box in the video. Public text from Facebook. */
  data class Comment(val id: String, val name: String, val message: String)

  /** Latest comments on our live video, newest first (empty when not live). */
  var comments: List<Comment> = emptyList()
    private set
  /** Facebook refused to give the comments (missing permission); try again after logging in again. */
  private var commentsDenied = false
  private var commentsBusy = false
  private val pollComments = Runnable { fetchComments() }

  /** True while the scene shows the comments box: only then are comments fetched. */
  var commentsWanted = false
    set(v) {
      if (field == v) return
      field = v
      scheduleComments(0)
    }

  init {
    load()
  }

  val connected get() = userToken.isNotEmpty()
  val hasLive get() = liveId != null

  private fun selected(): Target? = targets.firstOrNull { it.id == selectedId } ?: targets.firstOrNull()

  fun toJson(): JSONObject = JSONObject()
    .put("available", available)
    .put("connected", connected)
    .put("userName", userName)
    .put("working", working)
    .put("starting", starting)
    .put("selectedId", selected()?.id ?: "")
    .put("live", hasLive)
    .put("commentsDenied", commentsDenied)
    .put(
      "comments",
      JSONArray().apply {
        comments.forEach { put(JSONObject().put("id", it.id).put("name", it.name).put("message", it.message)) }
      },
    )
    .put(
      "targets",
      JSONArray().apply {
        targets.forEach { put(JSONObject().put("id", it.id).put("name", it.name).put("kind", it.kind)) }
      },
    )

  // ------------------------------------------------------------------ login

  private fun ensureSdk(): Boolean {
    if (!available) return false
    if (sdkReady) return true
    return runCatching {
      FacebookSdk.setApplicationId(BuildConfig.FB_APP_ID)
      FacebookSdk.setClientToken(BuildConfig.FB_CLIENT_TOKEN)
      @Suppress("DEPRECATION")
      FacebookSdk.sdkInitialize(activity.applicationContext)
      sdkReady = true
    }.isSuccess
  }

  fun connect() {
    if (working) return
    if (!ensureSdk()) {
      onToast("Facebook login is not set up in this version of the app yet.", true)
      return
    }
    val manager = LoginManager.getInstance()
    val cm = CallbackManager.Factory.create()
    callbackManager = cm
    manager.registerCallback(
      cm,
      object : FacebookCallback<LoginResult> {
        override fun onSuccess(result: LoginResult) {
          val token = result.accessToken.token
          // We keep our own encrypted copy; the SDK's plain cache is cleared.
          runCatching { LoginManager.getInstance().logOut() }
          loadAccount(token)
        }

        override fun onCancel() {
          working = false
          onChange()
        }

        override fun onError(error: FacebookException) {
          working = false
          onChange()
          onToast("Facebook login failed: " + (error.message ?: "unknown error").take(160), true)
        }
      },
    )
    working = true
    onChange()
    runCatching { manager.logIn(activity, PERMISSIONS) }.onFailure {
      working = false
      onChange()
      onToast("Could not open Facebook login.", true)
    }
  }

  /** Call from Activity.onActivityResult. */
  fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean =
    callbackManager?.onActivityResult(requestCode, resultCode, data) == true

  /** Reloads the Page list with the saved login. */
  fun refresh() {
    if (!connected || working) return
    working = true
    onChange()
    loadAccount(userToken)
  }

  private fun loadAccount(token: String) {
    working = true
    onChange()
    worker.execute {
      try {
        val me = graph("GET", "me", token, mapOf("fields" to "id,name"))
        val granted = graph("GET", "me/permissions", token, emptyMap())
          .optJSONArray("data").let { arr ->
            (0 until (arr?.length() ?: 0)).mapNotNull { i ->
              arr!!.optJSONObject(i)?.takeIf { it.optString("status") == "granted" }?.optString("permission")
            }.toSet()
          }
        val list = mutableListOf<Target>()
        if ("pages_show_list" in granted) {
          val pages = graph("GET", "me/accounts", token, mapOf("fields" to "id,name,access_token", "limit" to "100"))
          val data = pages.optJSONArray("data") ?: JSONArray()
          for (i in 0 until data.length()) {
            val p = data.optJSONObject(i) ?: continue
            val pageToken = p.optString("access_token")
            if (pageToken.isNotEmpty()) list += Target(p.optString("id"), p.optString("name"), "page", pageToken)
          }
        }
        if ("publish_video" in granted) list += Target("me", me.optString("name"), "profile", token)
        main.post {
          userName = me.optString("name")
          userToken = token
          targets = list
          if (targets.none { it.id == selectedId }) selectedId = targets.firstOrNull()?.id ?: ""
          save()
          working = false
          onChange()
          if (list.isEmpty()) {
            onToast("Connected, but Facebook gave no Page to go live on. Allow the Page permissions when logging in.", true)
          } else {
            onToast("Facebook connected.", false)
          }
        }
      } catch (e: GraphException) {
        main.post {
          working = false
          if (e.code == 190) forget()
          onChange()
          onToast("Facebook: " + e.message, true)
        }
      } catch (e: IOException) {
        main.post {
          working = false
          onChange()
          onToast("No internet connection to Facebook.", true)
        }
      }
    }
  }

  fun select(id: String) {
    if (targets.any { it.id == id }) {
      selectedId = id
      save()
      onChange()
    }
  }

  fun disconnect() {
    if (starting || hasLive) {
      onToast("Stop the live stream first.", false)
      return
    }
    forget()
    if (sdkReady) runCatching { LoginManager.getInstance().logOut() }
    onChange()
    onToast("Facebook disconnected from this phone.", false)
  }

  private fun forget() {
    userName = ""
    userToken = ""
    targets = emptyList()
    selectedId = ""
    store.clear()
  }

  // ------------------------------------------------------------------ live

  /**
   * Creates a live video on the selected Page and hands its RTMPS address to [startStream]
   * (server, key). Returns false when it could not even begin.
   */
  fun goLive(title: String, description: String, startStream: (String, String) -> Boolean): Boolean {
    if (starting || hasLive) return false
    val target = selected()
    if (target == null) {
      onToast("Connect Facebook and choose a Page first.", true)
      return false
    }
    starting = true
    onChange()
    val params = mutableMapOf("status" to "LIVE_NOW")
    title.trim().take(250).takeIf { it.isNotEmpty() }?.let { params["title"] = it }
    description.trim().take(2000).takeIf { it.isNotEmpty() }?.let { params["description"] = it }
    worker.execute {
      try {
        val live = graph("POST", "${target.id}/live_videos", target.token, params)
        val id = live.optString("id")
        val url = live.optString("secure_stream_url").ifEmpty { live.optString("stream_url") }
        val (server, key) = splitStreamUrl(url) ?: throw GraphException("Facebook did not return a stream address.", 0)
        main.post {
          starting = false
          liveId = id
          liveToken = target.token
          comments = emptyList()
          commentsDenied = false
          if (!startStream(server, key)) end() else scheduleComments(COMMENTS_FIRST_MS)
          onChange()
        }
      } catch (e: GraphException) {
        main.post {
          starting = false
          if (e.code == 190) forget()
          onChange()
          onToast("Facebook: " + e.message, true)
        }
      } catch (e: IOException) {
        main.post {
          starting = false
          onChange()
          onToast("No internet connection to Facebook.", true)
        }
      }
    }
    return true
  }

  /** Ends the Facebook live video (after the stream stopped or failed). Safe to call twice. */
  fun end() {
    val id = liveId ?: return
    val token = liveToken
    liveId = null
    liveToken = ""
    main.removeCallbacks(pollComments)
    if (comments.isNotEmpty()) {
      comments = emptyList()
      onChange()
    }
    worker.execute {
      runCatching { graph("POST", id, token, mapOf("end_live_video" to "true")) }
    }
  }

  // ------------------------------------------------------------------ comments

  private fun scheduleComments(delayMs: Long) {
    main.removeCallbacks(pollComments)
    if (commentsWanted && liveId != null && !commentsDenied) main.postDelayed(pollComments, delayMs)
  }

  /** Reads the newest comments of our live video (every few seconds, only while the box is shown). */
  private fun fetchComments() {
    val id = liveId ?: return
    if (commentsBusy) return
    commentsBusy = true
    val token = liveToken
    worker.execute {
      val result = runCatching {
        graph(
          "GET",
          "$id/comments",
          token,
          mapOf(
            "fields" to "id,message,from{name}",
            "order" to "reverse_chronological",
            "live_filter" to "no_filter",
            "limit" to MAX_COMMENTS.toString(),
          ),
        )
      }
      main.post {
        commentsBusy = false
        if (liveId != id) return@post
        result.onSuccess { json ->
          val data = json.optJSONArray("data") ?: JSONArray()
          val list = (0 until data.length()).mapNotNull { i ->
            val c = data.optJSONObject(i) ?: return@mapNotNull null
            val text = c.optString("message").replace(Regex("\\s+"), " ").trim().take(MAX_COMMENT_CHARS)
            if (text.isEmpty()) return@mapNotNull null
            val name = c.optJSONObject("from")?.optString("name").orEmpty().trim().take(60)
            Comment(c.optString("id").take(80), name, text)
          }
          if (list != comments) {
            comments = list
            onChange()
          }
        }
        result.onFailure { e ->
          if (e is GraphException && e.code in DENIED_CODES) {
            commentsDenied = true
            onChange()
            onToast(
              "Facebook did not allow reading comments. Disconnect Facebook in Settings, connect again and allow every permission.",
              true,
            )
          }
        }
        scheduleComments(COMMENTS_EVERY_MS)
      }
    }
  }

  fun release() {
    main.removeCallbacks(pollComments)
    end()
    worker.shutdown()
  }

  // ------------------------------------------------------------------ storage

  private fun save() {
    val o = JSONObject()
      .put("userName", userName)
      .put("userToken", userToken)
      .put("selectedId", selectedId)
      .put(
        "targets",
        JSONArray().apply {
          targets.forEach {
            put(JSONObject().put("id", it.id).put("name", it.name).put("kind", it.kind).put("token", it.token))
          }
        },
      )
    store.save(o.toString())
  }

  private fun load() {
    val o = store.load()?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return
    userName = o.optString("userName")
    userToken = o.optString("userToken")
    selectedId = o.optString("selectedId")
    val arr = o.optJSONArray("targets") ?: JSONArray()
    targets = (0 until arr.length()).mapNotNull { i ->
      arr.optJSONObject(i)?.let { Target(it.optString("id"), it.optString("name"), it.optString("kind"), it.optString("token")) }
    }.filter { it.id.isNotEmpty() && it.token.isNotEmpty() }
  }

  // ------------------------------------------------------------------ Graph API

  private class GraphException(message: String, val code: Int) : Exception(message)

  /** One Graph API call. The token goes in the Authorization header, never in a URL. */
  private fun graph(method: String, path: String, token: String, params: Map<String, String>): JSONObject {
    val query = params.entries.joinToString("&") {
      URLEncoder.encode(it.key, "UTF-8") + "=" + URLEncoder.encode(it.value, "UTF-8")
    }
    val url = URL("$GRAPH/$path" + if (method == "GET" && query.isNotEmpty()) "?$query" else "")
    val conn = url.openConnection() as HttpURLConnection
    try {
      conn.requestMethod = method
      conn.connectTimeout = 15_000
      conn.readTimeout = 20_000
      conn.setRequestProperty("Authorization", "Bearer $token")
      if (method == "POST") {
        conn.doOutput = true
        conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
        conn.outputStream.use { it.write(query.toByteArray(Charsets.UTF_8)) }
      }
      val code = conn.responseCode
      val body = (if (code in 200..299) conn.inputStream else conn.errorStream)
        ?.bufferedReader()?.use { it.readText() }.orEmpty()
      val json = runCatching { JSONObject(body) }.getOrElse { JSONObject() }
      json.optJSONObject("error")?.let { err ->
        val msg = err.optString("error_user_msg").ifEmpty { err.optString("message") }.ifEmpty { "error $code" }
        throw GraphException(msg.take(200), err.optInt("code"))
      }
      if (code !in 200..299) throw GraphException("error $code", 0)
      return json
    } finally {
      conn.disconnect()
    }
  }

  companion object {
    private const val GRAPH = "https://graph.facebook.com/v27.0"
    private const val COMMENTS_FIRST_MS = 4_000L
    private const val COMMENTS_EVERY_MS = 5_000L
    private const val MAX_COMMENTS = 6
    private const val MAX_COMMENT_CHARS = 160
    /** Permission errors: no use asking again until the user logs in again. */
    private val DENIED_CODES = setOf(10, 100, 190, 200)

    /** What we ask for at login; set in android/facebook.properties (fb.permissions) if needed. */
    private val PERMISSIONS: List<String> =
      BuildConfig.FB_PERMISSIONS.split(',').map { it.trim() }.filter { it.isNotEmpty() }

    /** rtmps://live-api-s.facebook.com:443/rtmp/FB-123-abc?s=... -> (".../rtmp", "FB-123-abc?s=...") */
    fun splitStreamUrl(url: String): Pair<String, String>? {
      if (!url.startsWith("rtmps://") && !url.startsWith("rtmp://")) return null
      val marker = url.indexOf("/rtmp/")
      val cut = if (marker > 0) marker + "/rtmp".length else url.substringBefore('?').lastIndexOf('/')
      if (cut <= "rtmps://".length || cut >= url.length - 1) return null
      return url.substring(0, cut) to url.substring(cut + 1)
    }
  }
}
