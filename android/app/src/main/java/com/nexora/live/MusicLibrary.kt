package com.nexora.live

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** Songs the user added (links to files on the phone, never uploaded anywhere). */
class MusicLibrary(context: Context) {
  data class Track(val id: String, val name: String, val uri: Uri)

  private val prefs = context.getSharedPreferences("nxl_music", Context.MODE_PRIVATE)

  var volume: Int
    get() = prefs.getInt("volume", 40)
    set(v) = prefs.edit().putInt("volume", v.coerceIn(0, 100)).apply()

  var loop: Boolean
    get() = prefs.getBoolean("loop", true)
    set(v) = prefs.edit().putBoolean("loop", v).apply()

  fun tracks(): List<Track> = runCatching {
    val arr = JSONArray(prefs.getString("tracks", "[]"))
    (0 until arr.length()).mapNotNull { i ->
      val o = arr.optJSONObject(i) ?: return@mapNotNull null
      Track(o.optString("id"), o.optString("name"), Uri.parse(o.optString("uri")))
    }
  }.getOrDefault(emptyList())

  fun find(id: String) = tracks().firstOrNull { it.id == id }

  fun add(name: String, uri: Uri): Track? {
    val list = tracks()
    if (list.size >= MAX_TRACKS) return null
    list.firstOrNull { it.uri == uri }?.let { return it }
    val t = Track(UUID.randomUUID().toString().take(8), name.take(60), uri)
    save(list + t)
    return t
  }

  fun remove(id: String): Track? {
    val list = tracks()
    val t = list.firstOrNull { it.id == id } ?: return null
    save(list - t)
    return t
  }

  private fun save(list: List<Track>) {
    val arr = JSONArray()
    list.forEach { arr.put(JSONObject().put("id", it.id).put("name", it.name).put("uri", it.uri.toString())) }
    prefs.edit().putString("tracks", arr.toString()).apply()
  }

  companion object {
    const val MAX_TRACKS = 30
  }
}
