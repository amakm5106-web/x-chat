import 'package:flutter_test/flutter_test.dart';
import 'package:xchat/telegram.dart';

void main() {
  group('TgMessage.parseContent', () {
    test('text message', () {
      final p = TgMessage.parseContent({
        '@type': 'messageText',
        'text': {'@type': 'formattedText', 'text': 'မင်္ဂလာပါ', 'entities': []},
      });
      expect(p.$1, 'မင်္ဂလာပါ');
      expect(p.$2, '');
    });

    test('photo with caption picks medium size', () {
      final p = TgMessage.parseContent({
        '@type': 'messagePhoto',
        'caption': {'@type': 'formattedText', 'text': 'ပုံ', 'entities': []},
        'photo': {
          'sizes': [
            {
              'type': 's',
              'photo': {
                'id': 1,
                'local': {'path': '', 'is_downloading_completed': false},
              },
            },
            {
              'type': 'x',
              'photo': {
                'id': 2,
                'local': {
                  'path': '/tmp/a.jpg',
                  'is_downloading_completed': true,
                },
              },
            },
          ],
          'minithumbnail': {'data': 'aGk='},
        },
      });
      expect(p.$1, 'ပုံ');
      expect(p.$2, '[ဓာတ်ပုံ]');
      expect(p.$3, 2);
      expect(p.$4, '/tmp/a.jpg');
      expect(p.$5, isNotNull);
    });

    test('unknown content falls back honestly', () {
      final p = TgMessage.parseContent({'@type': 'messageSomethingNew'});
      expect(p.$2, '[စာ]');
    });
  });

  group('TgChat.fromJson', () {
    test('main list position, unread, last message', () {
      final chat = TgChat.fromJson({
        'id': 123,
        'title': 'သူငယ်ချင်း',
        'type': {'@type': 'chatTypePrivate', 'user_id': 42},
        'unread_count': 3,
        'positions': [
          {
            'list': {'@type': 'chatListMain'},
            'order': '999',
            'is_pinned': true,
          },
        ],
        'last_message': {
          'id': 10,
          'chat_id': 123,
          'sender_id': {'@type': 'messageSenderUser', 'user_id': 42},
          'is_outgoing': false,
          'date': 1700000000,
          'content': {
            '@type': 'messageText',
            'text': {'@type': 'formattedText', 'text': 'hi', 'entities': []},
          },
        },
      });
      expect(chat.isPrivate, isTrue);
      expect(chat.order, 999);
      expect(chat.isPinned, isTrue);
      expect(chat.unreadCount, 3);
      expect(chat.lastMessage?.preview, 'hi');
    });

    test('channel detection', () {
      final chat = TgChat.fromJson({
        'id': -1001,
        'title': 'Channel',
        'type': {
          '@type': 'chatTypeSupergroup',
          'supergroup_id': 1,
          'is_channel': true,
        },
        'positions': [],
      });
      expect(chat.isChannel, isTrue);
      expect(chat.isGroup, isFalse);
    });
  });

  group('TgException.burmese', () {
    test('maps common auth errors', () {
      expect(
        const TgException(400, 'PHONE_CODE_INVALID').burmese,
        contains('ကုဒ် မှား'),
      );
      expect(
        const TgException(400, 'PASSWORD_HASH_INVALID').burmese,
        contains('စကားဝှက်'),
      );
      expect(const TgException(420, 'FLOOD_WAIT_30').burmese, contains('30'));
    });
  });

  test('credentials absent in test build (no dart-define)', () {
    expect(tgCredentialsPresent, isFalse);
  });

  group('service chat masking', () {
    test('777000 preview never leaks the login code', () {
      final msg = TgMessage.fromJson({
        'id': 1,
        'chat_id': 777000,
        'sender_id': {'@type': 'messageSenderUser', 'user_id': 777000},
        'is_outgoing': false,
        'date': 1700000000,
        'content': {
          '@type': 'messageText',
          'text': {'@type': 'formattedText', 'text': 'Login code: 12345'},
        },
      });
      expect(msg.preview, tgServiceMaskedPreview);
      expect(msg.preview.contains('12345'), isFalse);
      // Inside the open chat the user still sees the real code.
      expect(msg.bubbleText.contains('12345'), isTrue);
    });

    test('normal chat preview unchanged', () {
      final msg = TgMessage.fromJson({
        'id': 2,
        'chat_id': 555,
        'sender_id': {'@type': 'messageSenderUser', 'user_id': 555},
        'is_outgoing': false,
        'date': 1700000000,
        'content': {
          '@type': 'messageText',
          'text': {'@type': 'formattedText', 'text': 'ဟယ်လို 12345'},
        },
      });
      expect(msg.preview, 'ဟယ်လို 12345');
    });
  });
}
