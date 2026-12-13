package com.xchat.xchat

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File

class MainActivity : FlutterActivity() {
    private var mediaChannel: MethodChannel? = null
    private var pickResult: MethodChannel.Result? = null
    private var recordResult: MethodChannel.Result? = null
    private var recorder: MediaRecorder? = null
    private var recordFile: File? = null
    private var recordStartMs: Long = 0
    private var player: MediaPlayer? = null

    companion object {
        private const val PICK_REQUEST = 4101
        private const val RECORD_PERMISSION_REQUEST = 4102
        private const val LOCATION_PERMISSION_REQUEST = 4103
        private const val MULTI_PICK_REQUEST = 4104
        private const val BIOMETRIC_REQUEST = 4105
        private const val VIDEO_REQUEST = 4106
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // TDLib needs a persistent database/files directory and device info.
        // A tiny channel avoids adding the path_provider plugin (and its
        // Gradle dependencies) just for filesDir.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "xchat/storage")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "deviceInfo" -> result.success(
                        mapOf(
                            "filesDir" to filesDir.absolutePath,
                            "deviceModel" to (Build.MODEL ?: "Android"),
                            "systemVersion" to (Build.VERSION.RELEASE ?: ""),
                        )
                    )
                    else -> result.notImplemented()
                }
            }

        // Media: system file/photo picker, voice recording (OGG/Opus on
        // Android 10+, AAC fallback), audio playback. Implemented natively
        // so no extra pub plugins / Gradle dependencies are needed.
        mediaChannel = MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger, "xchat/media"
        )
        mediaChannel?.setMethodCallHandler { call, result ->
            when (call.method) {
                "pickFile" -> pickFile(call.argument<String>("mime") ?: "*/*", result)
                "startRecord" -> startRecord(result)
                "stopRecord" -> stopRecord(result)
                "cancelRecord" -> {
                    cancelRecord()
                    result.success(null)
                }
                "playAudio" -> playAudio(call.argument<String>("path") ?: "", result)
                "stopAudio" -> {
                    stopAudio(notify = false)
                    result.success(null)
                }
                "getLocation" -> getLocation(result)
                "biometricAuth" -> biometricAuth(result)
                "pickMultipleImages" -> pickMultipleImages(result)
                "recordVideo" -> recordVideo(result)
                "openFile" -> openFile(
                    call.argument<String>("path") ?: "",
                    call.argument<String>("mime") ?: "*/*",
                    result
                )
                else -> result.notImplemented()
            }
        }
    }

    private fun pickFile(mime: String, result: MethodChannel.Result) {
        if (pickResult != null) {
            result.error("BUSY", "picker already open", null)
            return
        }
        pickResult = result
        val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
            type = mime
            addCategory(Intent.CATEGORY_OPENABLE)
        }
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(intent, PICK_REQUEST)
        } catch (e: Exception) {
            pickResult = null
            result.error("NO_PICKER", e.message, null)
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == VIDEO_REQUEST) {
            val r = videoResult ?: return
            videoResult = null
            val uri: Uri? = if (resultCode == Activity.RESULT_OK) data?.data else null
            if (uri == null) {
                r.success(null)
                return
            }
            Thread {
                try {
                    val dir = File(cacheDir, "video").apply { mkdirs() }
                    val out = File(dir, "videonote_${System.currentTimeMillis()}.mp4")
                    contentResolver.openInputStream(uri)?.use { ins ->
                        out.outputStream().use { ins.copyTo(it) }
                    }
                    runOnUiThread { r.success(out.absolutePath) }
                } catch (e: Exception) {
                    runOnUiThread { r.error("VIDEO_FAILED", e.message, null) }
                }
            }.start()
            return
        }
        if (requestCode == BIOMETRIC_REQUEST) {
            val r = biometricResult ?: return
            biometricResult = null
            r.success(resultCode == Activity.RESULT_OK)
            return
        }
        if (requestCode == MULTI_PICK_REQUEST) {
            val r = multiPickResult ?: return
            multiPickResult = null
            if (resultCode != Activity.RESULT_OK || data == null) {
                r.success(emptyList<String>())
                return
            }
            val uris = mutableListOf<Uri>()
            val clip = data.clipData
            if (clip != null) {
                for (i in 0 until clip.itemCount) uris.add(clip.getItemAt(i).uri)
            } else if (data.data != null) {
                uris.add(data.data!!)
            }
            Thread {
                val paths = mutableListOf<String>()
                for ((index, uri) in uris.withIndex()) {
                    try {
                        val dir = File(cacheDir, "picked").apply { mkdirs() }
                        val out = File(
                            dir,
                            "${System.currentTimeMillis()}_album_$index.jpg"
                        )
                        contentResolver.openInputStream(uri)?.use { ins ->
                            out.outputStream().use { ins.copyTo(it) }
                        }
                        paths.add(out.absolutePath)
                    } catch (_: Exception) {}
                }
                runOnUiThread { r.success(paths) }
            }.start()
            return
        }
        if (requestCode != PICK_REQUEST) return
        val result = pickResult ?: return
        pickResult = null
        val uri: Uri? = if (resultCode == Activity.RESULT_OK) data?.data else null
        if (uri == null) {
            result.success(null)
            return
        }
        Thread {
            try {
                var name = "file"
                contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0 && cursor.moveToFirst()) {
                        cursor.getString(idx)?.let { name = it }
                    }
                }
                val mime = contentResolver.getType(uri) ?: "application/octet-stream"
                val safeName = name.replace(Regex("[^A-Za-z0-9._-]"), "_")
                val dir = File(cacheDir, "picked").apply { mkdirs() }
                val out = File(dir, "${System.currentTimeMillis()}_$safeName")
                val input = contentResolver.openInputStream(uri)
                    ?: throw IllegalStateException("cannot open file")
                input.use { ins -> out.outputStream().use { ins.copyTo(it) } }
                runOnUiThread {
                    result.success(
                        mapOf(
                            "path" to out.absolutePath,
                            "name" to name,
                            "mime" to mime,
                            "size" to out.length(),
                        )
                    )
                }
            } catch (e: Exception) {
                runOnUiThread { result.error("PICK_FAILED", e.message, null) }
            }
        }.start()
    }

    private fun startRecord(result: MethodChannel.Result) {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            recordResult = result
            requestPermissions(
                arrayOf(Manifest.permission.RECORD_AUDIO),
                RECORD_PERMISSION_REQUEST
            )
            return
        }
        beginRecording(result)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == LOCATION_PERMISSION_REQUEST) {
            val locResult = locationResult ?: return
            locationResult = null
            if (grantResults.any { it == PackageManager.PERMISSION_GRANTED }) {
                fetchLocation(locResult)
            } else {
                locResult.error("NO_PERMISSION", "location permission denied", null)
            }
            return
        }
        if (requestCode != RECORD_PERMISSION_REQUEST) return
        val result = recordResult ?: return
        recordResult = null
        if (grantResults.isNotEmpty() &&
            grantResults[0] == PackageManager.PERMISSION_GRANTED
        ) {
            beginRecording(result)
        } else {
            result.error("NO_PERMISSION", "microphone permission denied", null)
        }
    }

    private fun beginRecording(result: MethodChannel.Result) {
        try {
            cancelRecord()
            val useOpus = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
            val ext = if (useOpus) "ogg" else "m4a"
            val dir = File(cacheDir, "voice").apply { mkdirs() }
            val file = File(dir, "voice_${System.currentTimeMillis()}.$ext")
            @Suppress("DEPRECATION")
            val rec = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(this)
            } else {
                MediaRecorder()
            }
            rec.setAudioSource(MediaRecorder.AudioSource.MIC)
            if (useOpus) {
                rec.setOutputFormat(MediaRecorder.OutputFormat.OGG)
                rec.setAudioEncoder(MediaRecorder.AudioEncoder.OPUS)
            } else {
                rec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                rec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            }
            rec.setAudioSamplingRate(48000)
            rec.setAudioEncodingBitRate(32000)
            rec.setOutputFile(file.absolutePath)
            rec.prepare()
            rec.start()
            recorder = rec
            recordFile = file
            recordStartMs = System.currentTimeMillis()
            result.success(mapOf("format" to ext))
        } catch (e: Exception) {
            result.error("RECORD_FAILED", e.message, null)
        }
    }

    private fun stopRecord(result: MethodChannel.Result) {
        val rec = recorder
        val file = recordFile
        recorder = null
        recordFile = null
        if (rec == null || file == null) {
            result.success(null)
            return
        }
        val durationSec = ((System.currentTimeMillis() - recordStartMs) / 1000)
            .toInt().coerceAtLeast(1)
        try {
            rec.stop()
        } catch (e: Exception) {
            // Too short / no data: treat as cancelled.
            try { rec.release() } catch (_: Exception) {}
            file.delete()
            result.success(null)
            return
        }
        try { rec.release() } catch (_: Exception) {}
        if (!file.exists() || file.length() == 0L) {
            result.success(null)
            return
        }
        result.success(
            mapOf(
                "path" to file.absolutePath,
                "duration" to durationSec,
                "format" to file.extension,
            )
        )
    }

    private fun cancelRecord() {
        val rec = recorder
        recorder = null
        if (rec != null) {
            try { rec.stop() } catch (_: Exception) {}
            try { rec.release() } catch (_: Exception) {}
        }
        recordFile?.delete()
        recordFile = null
    }

    private fun playAudio(path: String, result: MethodChannel.Result) {
        try {
            stopAudio(notify = false)
            val mp = MediaPlayer()
            mp.setDataSource(path)
            mp.setOnCompletionListener { stopAudio(notify = true) }
            mp.setOnErrorListener { _, _, _ ->
                stopAudio(notify = true)
                true
            }
            mp.prepare()
            mp.start()
            player = mp
            result.success(mapOf("durationMs" to mp.duration))
        } catch (e: Exception) {
            result.error("PLAY_FAILED", e.message, null)
        }
    }

    private fun stopAudio(notify: Boolean) {
        val mp = player
        player = null
        if (mp != null) {
            try { mp.stop() } catch (_: Exception) {}
            try { mp.release() } catch (_: Exception) {}
        }
        if (notify) {
            runOnUiThread { mediaChannel?.invokeMethod("audioDone", null) }
        }
    }

    private fun openFile(path: String, mime: String, result: MethodChannel.Result) {
        // Copy into MediaStore Downloads and open that content URI, so no
        // FileProvider is needed. Falls back to a plain file URI on old
        // Android versions.
        Thread {
            try {
                val file = File(path)
                val uri: Uri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = android.content.ContentValues().apply {
                        put(android.provider.MediaStore.Downloads.DISPLAY_NAME, file.name)
                        put(android.provider.MediaStore.Downloads.MIME_TYPE, mime)
                        put(android.provider.MediaStore.Downloads.IS_PENDING, 1)
                    }
                    val collection =
                        android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI
                    val item = contentResolver.insert(collection, values)
                        ?: throw IllegalStateException("MediaStore insert failed")
                    contentResolver.openOutputStream(item)?.use { out ->
                        file.inputStream().use { it.copyTo(out) }
                    }
                    values.clear()
                    values.put(android.provider.MediaStore.Downloads.IS_PENDING, 0)
                    contentResolver.update(item, values, null, null)
                    item
                } else {
                    Uri.fromFile(file)
                }
                runOnUiThread {
                    try {
                        val intent = Intent(Intent.ACTION_VIEW).apply {
                            setDataAndType(uri, mime)
                            addFlags(
                                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                                    Intent.FLAG_ACTIVITY_NEW_TASK
                            )
                        }
                        startActivity(intent)
                        result.success(true)
                    } catch (e: Exception) {
                        result.error("OPEN_FAILED", e.message, null)
                    }
                }
            } catch (e: Exception) {
                runOnUiThread { result.error("OPEN_FAILED", e.message, null) }
            }
        }.start()
    }

    private var locationResult: MethodChannel.Result? = null

    private fun getLocation(result: MethodChannel.Result) {
        val fine = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
        val coarse = checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
        if (fine != PackageManager.PERMISSION_GRANTED &&
            coarse != PackageManager.PERMISSION_GRANTED
        ) {
            locationResult = result
            requestPermissions(
                arrayOf(
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                ),
                LOCATION_PERMISSION_REQUEST
            )
            return
        }
        fetchLocation(result)
    }

    private fun fetchLocation(result: MethodChannel.Result) {
        try {
            val lm = getSystemService(LOCATION_SERVICE) as android.location.LocationManager
            val providers = listOf(
                android.location.LocationManager.GPS_PROVIDER,
                android.location.LocationManager.NETWORK_PROVIDER,
                android.location.LocationManager.PASSIVE_PROVIDER
            )
            var best: android.location.Location? = null
            for (p in providers) {
                try {
                    @Suppress("MissingPermission")
                    val loc = lm.getLastKnownLocation(p)
                    if (loc != null &&
                        (best == null || loc.time > best.time)
                    ) best = loc
                } catch (_: Exception) {}
            }
            if (best != null) {
                result.success(
                    mapOf("latitude" to best.latitude, "longitude" to best.longitude)
                )
                return
            }
            // No cached fix: request a single update with a timeout.
            val provider = providers.firstOrNull {
                try { lm.isProviderEnabled(it) } catch (_: Exception) { false }
            }
            if (provider == null) {
                result.error("NO_LOCATION", "location providers disabled", null)
                return
            }
            var done = false
            val listener = object : android.location.LocationListener {
                override fun onLocationChanged(loc: android.location.Location) {
                    if (done) return
                    done = true
                    try { lm.removeUpdates(this) } catch (_: Exception) {}
                    runOnUiThread {
                        result.success(
                            mapOf(
                                "latitude" to loc.latitude,
                                "longitude" to loc.longitude
                            )
                        )
                    }
                }
                @Deprecated("Deprecated in Java")
                override fun onStatusChanged(p: String?, s: Int, e: android.os.Bundle?) {}
                override fun onProviderEnabled(p: String) {}
                override fun onProviderDisabled(p: String) {}
            }
            @Suppress("MissingPermission")
            lm.requestLocationUpdates(provider, 0L, 0f, listener)
            android.os.Handler(mainLooper).postDelayed({
                if (!done) {
                    done = true
                    try { lm.removeUpdates(listener) } catch (_: Exception) {}
                    result.error("NO_LOCATION", "location timeout", null)
                }
            }, 15000)
        } catch (e: Exception) {
            result.error("NO_LOCATION", e.message, null)
        }
    }

    private var multiPickResult: MethodChannel.Result? = null

    private fun pickMultipleImages(result: MethodChannel.Result) {
        if (multiPickResult != null) {
            result.error("BUSY", "picker already open", null)
            return
        }
        multiPickResult = result
        val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
            type = "image/*"
            addCategory(Intent.CATEGORY_OPENABLE)
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(intent, MULTI_PICK_REQUEST)
        } catch (e: Exception) {
            multiPickResult = null
            result.error("NO_PICKER", e.message, null)
        }
    }

    private fun biometricAuth(result: MethodChannel.Result) {
        // Fingerprint/face unlock via AndroidX BiometricPrompt is not
        // bundled; use the platform fingerprint API when available.
        try {
            val km = getSystemService(KEYGUARD_SERVICE) as android.app.KeyguardManager
            if (!km.isDeviceSecure) {
                result.error("NO_BIOMETRIC", "device has no lock screen", null)
                return
            }
            val intent = km.createConfirmDeviceCredentialIntent(
                "X Chat", "လက်ဗွေ / PIN နဲ့ ဖွင့်ပါ"
            )
            if (intent == null) {
                result.error("NO_BIOMETRIC", "not available", null)
                return
            }
            biometricResult = result
            @Suppress("DEPRECATION")
            startActivityForResult(intent, BIOMETRIC_REQUEST)
        } catch (e: Exception) {
            result.error("NO_BIOMETRIC", e.message, null)
        }
    }

    private var biometricResult: MethodChannel.Result? = null

    private var videoResult: MethodChannel.Result? = null

    private fun recordVideo(result: MethodChannel.Result) {
        if (videoResult != null) {
            result.error("BUSY", "camera already open", null)
            return
        }
        videoResult = result
        val intent = Intent(android.provider.MediaStore.ACTION_VIDEO_CAPTURE).apply {
            putExtra(android.provider.MediaStore.EXTRA_DURATION_LIMIT, 60)
            putExtra(android.provider.MediaStore.EXTRA_VIDEO_QUALITY, 0)
        }
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(intent, VIDEO_REQUEST)
        } catch (e: Exception) {
            videoResult = null
            result.error("NO_CAMERA", e.message, null)
        }
    }

    override fun onDestroy() {
        cancelRecord()
        stopAudio(notify = false)
        super.onDestroy()
    }
}
