package com.nexora.live

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Keeps the Facebook stream key (and the Facebook login, entry "facebook") on this phone only, encrypted with an AES-256-GCM key that lives
 * in the Android Keystore (it cannot be read out of the device). The plain key is never logged,
 * never sent to the web page and never leaves the phone except inside the RTMPS connection.
 */
class SecureKeyStore(context: Context, private val entry: String = "stream_key") {

  private val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun has(): Boolean = prefs.contains(entry)

  fun save(plain: String) {
    val cipher = Cipher.getInstance(TRANSFORMATION)
    cipher.init(Cipher.ENCRYPT_MODE, secretKey())
    val encrypted = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
    val packed = b64(cipher.iv) + ":" + b64(encrypted)
    prefs.edit().putString(entry, packed).apply()
  }

  /** Returns the key, or null when none is saved or it can no longer be decrypted. */
  fun load(): String? {
    val packed = prefs.getString(entry, null) ?: return null
    return try {
      val (iv, data) = packed.split(":", limit = 2).map { Base64.decode(it, Base64.NO_WRAP) }
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, iv))
      String(cipher.doFinal(data), Charsets.UTF_8)
    } catch (_: Exception) {
      null
    }
  }

  fun clear() {
    prefs.edit().remove(entry).apply()
  }

  private fun secretKey(): SecretKey {
    val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
    (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
    val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
    gen.init(
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build(),
    )
    return gen.generateKey()
  }

  private fun b64(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)

  private companion object {
    const val ANDROID_KEYSTORE = "AndroidKeyStore"
    const val ALIAS = "nexora_live_stream_key"
    const val TRANSFORMATION = "AES/GCM/NoPadding"
    const val PREFS = "nxl_secure"
  }
}
