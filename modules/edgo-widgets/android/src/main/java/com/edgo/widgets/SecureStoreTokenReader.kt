package com.edgo.widgets

import android.content.Context
import android.util.Base64
import android.util.Log
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec

/**
 * Reads the EdSTEM bearer token directly from expo-secure-store's SharedPreferences
 * and decrypts it via AndroidKeyStore without duplicating the secret in another store.
 */
internal object SecureStoreTokenReader {
  private const val TAG = "EdGoWidgetAuth"
  private const val SHARED_PREFERENCES_NAME = "SecureStore"
  private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
  private const val DEFAULT_KEYCHAIN_SERVICE = "key_v1"
  private const val API_KEY_KEY = "edstem_bearer_token"

  private const val AES_SCHEME = "aes"
  private const val AES_CIPHER = "AES/GCM/NoPadding"
  private const val UNAUTHENTICATED_SUFFIX = "keystoreUnauthenticated"
  private const val MIN_GCM_TAG_LENGTH = 96

  fun readApiKey(context: Context): String? {
    val prefs = context.applicationContext.getSharedPreferences(
      SHARED_PREFERENCES_NAME,
      Context.MODE_PRIVATE,
    )
    val keychainAwareKey = "$DEFAULT_KEYCHAIN_SERVICE-$API_KEY_KEY"
    val raw = prefs.getString(keychainAwareKey, null)
      ?: prefs.getString(API_KEY_KEY, null)
      ?: return null

    return try {
      val encrypted = JSONObject(raw)
      if (encrypted.optBoolean("requireAuthentication", false)) {
        Log.w(TAG, "Bearer token requires user authentication; cannot decrypt in background")
        return null
      }
      val scheme = encrypted.optString("scheme", "")
      if (scheme != AES_SCHEME) {
        Log.w(TAG, "Unsupported SecureStore encryption scheme: $scheme")
        return null
      }

      val keychainService = encrypted.optString("keystoreAlias", DEFAULT_KEYCHAIN_SERVICE)
        .ifEmpty { DEFAULT_KEYCHAIN_SERVICE }
      val usesKeystoreSuffix = encrypted.optBoolean("usesKeystoreSuffix", false)

      val alias = if (usesKeystoreSuffix) {
        "$AES_CIPHER:$keychainService:$UNAUTHENTICATED_SUFFIX"
      } else {
        "$AES_CIPHER:$keychainService"
      }

      val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER)
      keyStore.load(null)
      if (!keyStore.containsAlias(alias)) {
        Log.w(TAG, "AndroidKeyStore alias not found: $alias")
        return null
      }
      val entry = keyStore.getEntry(alias, null) as? KeyStore.SecretKeyEntry ?: return null

      val ciphertext = Base64.decode(encrypted.getString("ct"), Base64.DEFAULT)
      val iv = Base64.decode(encrypted.getString("iv"), Base64.DEFAULT)
      val tagLength = encrypted.getInt("tlen")
      if (tagLength < MIN_GCM_TAG_LENGTH) return null

      val cipher = Cipher.getInstance(AES_CIPHER)
      cipher.init(Cipher.DECRYPT_MODE, entry.secretKey, GCMParameterSpec(tagLength, iv))
      val plaintext = String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8).trim()
      plaintext.ifEmpty { null }
    } catch (err: Exception) {
      Log.w(TAG, "Failed to read API key from SecureStore", err)
      null
    }
  }
}
