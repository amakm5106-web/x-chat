import 'dart:async';

import 'package:flutter/services.dart';

/// Native media bridge (see MainActivity.kt): system picker, voice
/// recording, audio playback, open-with. No pub plugins needed.
class PickedFile {
  final String path;
  final String name;
  final String mime;
  final int size;
  const PickedFile(this.path, this.name, this.mime, this.size);

  String get kind {
    if (mime.startsWith('image/')) return 'photo';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    return 'document';
  }
}

class NativeMedia {
  static const _channel = MethodChannel('xchat/media');
  static final StreamController<void> _audioDone =
      StreamController<void>.broadcast();
  static bool _handlerSet = false;

  static Stream<void> get audioDone {
    if (!_handlerSet) {
      _handlerSet = true;
      _channel.setMethodCallHandler((call) async {
        if (call.method == 'audioDone') _audioDone.add(null);
      });
    }
    return _audioDone.stream;
  }

  static Future<PickedFile?> pickFile({String mime = '*/*'}) async {
    final res = await _channel.invokeMapMethod<String, dynamic>('pickFile', {
      'mime': mime,
    });
    if (res == null) return null;
    return PickedFile(
      '${res['path']}',
      '${res['name']}',
      '${res['mime']}',
      (res['size'] as num?)?.toInt() ?? 0,
    );
  }

  /// Starts recording. Throws PlatformException NO_PERMISSION when the
  /// microphone permission is denied.
  static Future<void> startRecord() =>
      _channel.invokeMethod<void>('startRecord');

  /// Returns (path, durationSeconds, format) or null when too short.
  static Future<({String path, int duration, String format})?>
  stopRecord() async {
    final res = await _channel.invokeMapMethod<String, dynamic>('stopRecord');
    if (res == null) return null;
    return (
      path: '${res['path']}',
      duration: (res['duration'] as num?)?.toInt() ?? 1,
      format: '${res['format']}',
    );
  }

  static Future<void> cancelRecord() =>
      _channel.invokeMethod<void>('cancelRecord');

  static Future<void> playAudio(String path) =>
      _channel.invokeMethod<void>('playAudio', {'path': path});

  static Future<void> stopAudio() => _channel.invokeMethod<void>('stopAudio');

  /// Current device location (coarse/fine permission asked natively).
  static Future<({double latitude, double longitude})> getLocation() async {
    final res = await _channel.invokeMapMethod<String, dynamic>(
      'getLocation',
    );
    return (
      latitude: (res?['latitude'] as num?)?.toDouble() ?? 0,
      longitude: (res?['longitude'] as num?)?.toDouble() ?? 0,
    );
  }

  static Future<bool> biometricAuth() async {
    final res = await _channel.invokeMethod<bool>('biometricAuth');
    return res ?? false;
  }

  static Future<List<String>> pickMultipleImages() async {
    final res = await _channel.invokeListMethod<String>('pickMultipleImages');
    return res ?? const [];
  }

  static Future<String?> recordVideo() =>
      _channel.invokeMethod<String>('recordVideo');

  static Future<void> openFile(String path, {String mime = '*/*'}) =>
      _channel.invokeMethod<void>('openFile', {'path': path, 'mime': mime});
}
