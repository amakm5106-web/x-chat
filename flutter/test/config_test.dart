import 'package:flutter_test/flutter_test.dart';
import 'package:xchat/config.dart';

void main() {
  group('compareVersions', () {
    test('newer, older, equal', () {
      expect(compareVersions('1.1.0', '1.0.0'), greaterThan(0));
      expect(compareVersions('1.0.0', '1.1.0'), lessThan(0));
      expect(compareVersions('1.0.0', '1.0.0'), 0);
      expect(compareVersions('2', '1.9.9'), greaterThan(0));
      expect(compareVersions('1.0', '1.0.0'), 0);
    });

    test('junk input does not throw', () {
      expect(compareVersions('', ''), 0);
      expect(compareVersions('a.b', '1.0'), lessThan(0));
    });
  });

  group('RemoteConfig', () {
    test('defaults keep every feature on', () {
      const c = RemoteConfig();
      expect(c.feature('phoosar'), isTrue);
      expect(c.updateAvailable, isFalse);
      expect(c.updateRequired, isFalse);
    });

    test('parses server JSON defensively', () {
      final c = RemoteConfig.fromJson({
        'announcement': 'ဟယ်လို',
        'maintenance': true,
        'features': {'phoosar': false, 'junk': 'x'},
        'latestVersion': '9.9.9',
        'minVersion': '9.0.0',
        'apkUrl': 'https://example.com/x.apk',
      });
      expect(c.announcement, 'ဟယ်လို');
      expect(c.maintenance, isTrue);
      expect(c.feature('phoosar'), isFalse);
      expect(c.feature('chats'), isTrue);
      expect(c.updateAvailable, isTrue);
      expect(c.updateRequired, isTrue);
    });
  });
}
