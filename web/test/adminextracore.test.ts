import assert from 'node:assert/strict'
import { adminLogLabel, adminTogglesFor } from '../src/adminextracore.ts'

assert.equal(adminLogLabel('channelAdminLogEventActionDeleteMessage'), 'မက်ဆေ့ချ် ဖျက်တယ်')
assert.equal(adminLogLabel('channelAdminLogEventActionToggleNoForwards'), 'ကာကွယ်မှု (forward ပိတ်) ပြောင်းတယ်')
assert.equal(adminLogLabel('somethingNewFromServer'), 'လုပ်ဆောင်ချက် တစ်ခု')

assert.deepEqual(adminTogglesFor('channel', true), ['signatures', 'protect', 'joinToSend', 'joinRequest'])
assert.deepEqual(adminTogglesFor('supergroup', true), ['protect', 'joinRequest'])
assert.deepEqual(adminTogglesFor('group', false), ['protect'])

console.log('adminextracore ok')
