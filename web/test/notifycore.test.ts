import assert from 'node:assert/strict'
import {
  alertIsDuplicate, alertMode, alertMakesNoise, chatNotifyStore, chimeAllowed, chatNotifyKey, clearableLocalKeys, CHIME_MIN_GAP_MS,
  FOREVER_MUTE_UNTIL, muteUntilValue, notificationMatchesDelete,
  sanitizeChatNotify, sanitizeNotifyPrefs,
} from '../src/notifycore.ts'

const base = { dialogMuted: false, archived: false, defaultMuted: false }

// Normal message alerts fully; silent shows without noise.
assert.equal(alertMode(base), 'full')
assert.equal(alertMode({ ...base, isSilent: true }), 'silent')

// Muted never alerts, mention or not.
assert.equal(alertMode({ ...base, dialogMuted: true }), 'none')
assert.equal(alertMode({ ...base, dialogMuted: true, isMention: true }), 'none')

// Archived: mentions only.
assert.equal(alertMode({ ...base, archived: true }), 'none')
assert.equal(alertMode({ ...base, archived: true, isMention: true }), 'full')
assert.equal(alertMode({ ...base, archived: true, isMention: true, isSilent: true }), 'silent')

// Unknown dialog follows the account default for its kind.
assert.equal(alertMode({ dialogMuted: null, archived: false, defaultMuted: true }), 'none')
assert.equal(alertMode({ dialogMuted: null, archived: false, defaultMuted: false }), 'full')
// Known row wins over the default both ways.
assert.equal(alertMode({ dialogMuted: false, archived: false, defaultMuted: true }), 'full')
assert.equal(alertMode({ dialogMuted: true, archived: false, defaultMuted: false }), 'none')

// Chime throttle window.
assert.equal(chimeAllowed(0, CHIME_MIN_GAP_MS), true)
assert.equal(chimeAllowed(1000, 1000 + CHIME_MIN_GAP_MS - 1), false)
assert.equal(chimeAllowed(1000, 1000 + CHIME_MIN_GAP_MS), true)

// Per-account chat-notify keys.
assert.equal(chatNotifyKey(42), 'xchat-chat-notify:42')
assert.equal(chatNotifyKey(null), 'xchat-chat-notify')
assert.equal(chatNotifyKey(undefined), 'xchat-chat-notify')
assert.equal(chatNotifyKey(0), 'xchat-chat-notify')

// Cache-clear removes per-account variants, keeps login/settings/passcode.
assert.deepEqual(clearableLocalKeys([
  'xchat-drafts', 'xchat-drafts-slot2',
  'xchat-recent-searches', 'xchat-recent-searches:42',
  'xchat-dialog-cache-v1:42',
  'xchat-chat-notify', 'xchat-chat-notify:42',
  'xchat-notify', 'xchat-passcode', 'xchat-last-account', 'xchat-theme',
]), [
  'xchat-drafts', 'xchat-drafts-slot2',
  'xchat-recent-searches', 'xchat-recent-searches:42',
  'xchat-dialog-cache-v1:42',
  'xchat-chat-notify', 'xchat-chat-notify:42',
])


// Stored prefs sanitized: string "false" must not read as on.
const defs = { enabled: true, sound: true, vibrate: false, preview: true }
assert.deepEqual(sanitizeNotifyPrefs({ enabled: 'false', sound: false, junk: 1 }, defs),
  { enabled: true, sound: false, vibrate: false, preview: true })
assert.deepEqual(sanitizeNotifyPrefs(null, defs), defs)
assert.deepEqual(sanitizeNotifyPrefs([1], defs), defs)

// Per-chat prefs: junk sound/preview fall back.
assert.deepEqual(sanitizeChatNotify({ sound: 'loud', preview: 'yes' }), { sound: 'default', preview: null })
assert.deepEqual(sanitizeChatNotify({ sound: 'none', preview: false }), { sound: 'none', preview: false })
assert.deepEqual(sanitizeChatNotify(undefined), { sound: 'default', preview: null })

// Noise/throttle consumption.
assert.equal(alertMakesNoise({ sound: true, vibrate: false, chatSound: 'default' }), true)
assert.equal(alertMakesNoise({ sound: true, vibrate: false, chatSound: 'none' }), false)
assert.equal(alertMakesNoise({ sound: false, vibrate: false }), false)
assert.equal(alertMakesNoise({ sound: false, vibrate: true, chatSound: 'none' }), true)
assert.equal(alertMakesNoise({ quiet: true, sound: true, vibrate: true }), false)

// Corrupt store container recovers instead of breaking every save.
assert.deepEqual(chatNotifyStore(null), {})
assert.deepEqual(chatNotifyStore([1, 2]), {})
assert.deepEqual(chatNotifyStore('junk'), {})
assert.deepEqual(chatNotifyStore({ 42: { sound: 'soft' } }), { 42: { sound: 'soft' } })

// Forever mute is the real Telegram value, not now+365d.
assert.equal(muteUntilValue(Infinity, 1700000000), FOREVER_MUTE_UNTIL)
assert.equal(muteUntilValue(null, 1700000000), 0)
assert.equal(muteUntilValue(3600, 1700000000), 1700003600)
assert.equal(muteUntilValue(10 ** 12, 1700000000), FOREVER_MUTE_UNTIL)
assert.equal(muteUntilValue(-5, 1700000000), 1700000000)

// Deleted-message tray withdrawal: channel ids are per-channel,
// other chats share the account-wide sequence.
const del = new Set([10, 11])
assert.equal(notificationMatchesDelete({ chatId: 5, msgId: 10, isChannel: true }, del, 5), true)
assert.equal(notificationMatchesDelete({ chatId: 6, msgId: 10, isChannel: true }, del, 5), false)
assert.equal(notificationMatchesDelete({ chatId: 5, msgId: 10, isChannel: false }, del, 5), false)
assert.equal(notificationMatchesDelete({ chatId: 7, msgId: 11, isChannel: false }, del, null), true)
assert.equal(notificationMatchesDelete({ chatId: 7, msgId: 11, isChannel: true }, del, null), false)
assert.equal(notificationMatchesDelete({ chatId: 7, msgId: 99, isChannel: false }, del, null), false)
assert.equal(notificationMatchesDelete({}, del, null), false)

// Duplicate alert suppression window.
const alerted = new Map([['5:10', 1000]])
assert.equal(alertIsDuplicate(alerted, '5:10', 2000), true)
assert.equal(alertIsDuplicate(alerted, '5:11', 2000), false)
assert.equal(alertIsDuplicate(alerted, '5:10', 1000 + 10 * 60 * 1000), false)

console.log('notifycore: all assertions passed')
