import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  toLatinDigits, normalizePhone, phoneError, normalizeCode, contactPhone, phoneSearchDigits,
  maskPhone, codeSentNotice, resendWaitSec, normalizeSetupId,
} from '../src/authcore.ts'

test('Myanmar digits become Latin', () => {
  assert.equal(toLatinDigits('၀၉၁၂၃၄၅၆၇၈၉'), '09123456789')
  assert.equal(toLatinDigits('+95 abc'), '+95 abc')
})

test('phone normalization', () => {
  assert.equal(normalizePhone('+959123456789'), '+959123456789')
  assert.equal(normalizePhone('09123456789'), '+959123456789')
  assert.equal(normalizePhone('09 1234 56789'), '+959123456789')
  assert.equal(normalizePhone('+95-9-1234-56789'), '+959123456789')
  assert.equal(normalizePhone('(09) 123456789'), '+959123456789')
  assert.equal(normalizePhone('၀၉၁၂၃၄၅၆၇၈၉'), '+959123456789')
  assert.equal(normalizePhone('00959123456789'), '+959123456789')
  assert.equal(normalizePhone('959123456789'), '+959123456789')
  assert.equal(normalizePhone(''), '')
  assert.equal(normalizePhone('+95'), '+95')
})

test('phone inline error only for obvious problems', () => {
  assert.ok(phoneError(''))
  assert.ok(phoneError('+95'))
  assert.ok(phoneError('+123'))
  assert.ok(phoneError('abc'))
  assert.equal(phoneError('+959123456789'), null)
  assert.equal(phoneError('+14155552671'), null)
})

test('code normalization keeps digits only', () => {
  assert.equal(normalizeCode('12345'), '12345')
  assert.equal(normalizeCode(' ၁၂၃၄၅ '), '12345')
  assert.equal(normalizeCode('code: 12-345'), '12345')
  assert.equal(normalizeCode(''), '')
  assert.equal(normalizeCode('1234567890123').length, 10)
})

test('masked phone keeps country + last 3', () => {
  assert.equal(maskPhone('+959123456789'), '+95 ••• ••• 789')
  assert.equal(maskPhone('+14155552671'), '+•• ••• ••• 671')
  assert.equal(maskPhone('+95'), '+95')
})

test('code-sent notice per delivery type', () => {
  assert.match(codeSentNotice('app'), /Telegram app/)
  assert.match(codeSentNotice('sms'), /SMS/)
  assert.match(codeSentNotice('call'), /ဖုန်းခေါ်/)
  assert.match(codeSentNotice('email'), /email/)
  assert.ok(codeSentNotice('fragment'))
})

test('resend wait counts down to zero', () => {
  assert.equal(resendWaitSec(null, 1000), 0)
  assert.equal(resendWaitSec(61000, 1000), 60)
  assert.equal(resendWaitSec(1000, 61000), 0)
})

test('setup id keeps digits only', () => {
  assert.equal(normalizeSetupId('12345678'), '12345678')
  assert.equal(normalizeSetupId('၁၂၃၄၅'), '12345')
  assert.equal(normalizeSetupId('id: 12-34 abc'), '1234')
  assert.equal(normalizeSetupId(''), '')
  assert.equal(normalizeSetupId('1'.repeat(20)).length, 15)
})

import { rpcErrorText, authErrorToBurmese, isWrongPasswordError } from '../src/authcore.ts'

test('rpc error text reads text/message/name/cause', () => {
  assert.match(rpcErrorText({ text: 'PHONE_CODE_INVALID' }), /PHONE_CODE_INVALID/)
  assert.match(rpcErrorText(new Error('boom')), /boom/)
  assert.match(rpcErrorText({ message: 'wrap', cause: { text: 'PHONE_HASH_EXPIRED' } }), /PHONE_HASH_EXPIRED/)
})

test('login errors get specific Burmese, never generic', () => {
  for (const code of ['PHONE_CODE_INVALID','PHONE_CODE_EXPIRED','PHONE_HASH_EXPIRED',
    'PHONE_CODE_HASH_EMPTY','PHONE_CODE_EMPTY','SESSION_PASSWORD_NEEDED',
    'PASSWORD_HASH_INVALID','PHONE_NUMBER_UNOCCUPIED','PHONE_NUMBER_INVALID',
    'PHONE_NUMBER_BANNED','SIGN_IN_FAILED','NETWORK_MIGRATE_2','AUTH_RESTART',
    'FLOOD_WAIT_120','PHONE_NUMBER_FLOOD']) {
    const msg = authErrorToBurmese({ text: code })
    assert.ok(msg && !msg.includes('အမှားဖြစ်သွားတယ်'), code)
  }
  assert.equal(authErrorToBurmese({ text: 'SOMETHING_ELSE' }), null)
  assert.match(authErrorToBurmese({ cause: { text: 'PHONE_CODE_INVALID' } })!, /မှားနေ/)
})

test('contact phone accepts Myanmar digits and local format, rejects letters', () => {
  assert.equal(contactPhone('၀၉၁၂၃၄၅၆၇၈၉'), '+959123456789')
  assert.equal(contactPhone('09 1234 56789'), '+959123456789')
  assert.equal(contactPhone('+1 (202) 555-0100'), '+12025550100')
  assert.equal(contactPhone('call09123456789'), null)
  assert.equal(contactPhone('0912'), null)
  assert.equal(contactPhone(''), null)
})

test('phone search digits rewrite local prefix', () => {
  assert.equal(phoneSearchDigits('၀၉၁၂၃'), '959123')
  assert.equal(phoneSearchDigits('09-1234'), '9591234')
  assert.equal(phoneSearchDigits('+9591234'), '9591234')
  assert.equal(phoneSearchDigits('12345'), '12345')
  assert.equal(phoneSearchDigits('abc'), '')
})

test('wrong-password detection separates rejection from transient failure', () => {
  assert.equal(isWrongPasswordError({ text: 'PASSWORD_HASH_INVALID' }), true)
  assert.equal(isWrongPasswordError({ cause: { text: 'PASSWORD_HASH_INVALID' } }), true)
  assert.equal(isWrongPasswordError(new Error('timeout')), false)
  assert.equal(isWrongPasswordError({ text: 'PHONE_PASSWORD_FLOOD_60' }), false)
  assert.equal(isWrongPasswordError(null), false)
})

import {
  isTextCodeType, expectedCodeLength, normalizeAuthCode, codeComplete, loginPhoneError,
} from '../src/authcore.ts'

test('code length from server gates digit codes, flash call is 5', () => {
  assert.equal(expectedCodeLength('app', 5), 5)
  assert.equal(expectedCodeLength('flash_call', 0), 5)
  assert.equal(expectedCodeLength('missed_call', 0), 5)
  assert.equal(expectedCodeLength('sms', 0), null)
  assert.equal(expectedCodeLength('sms_word', 6), null)
  assert.equal(codeComplete('1234', 'app', 5), false)
  assert.equal(codeComplete('12345', 'app', 5), true)
  assert.equal(codeComplete('123', 'sms', 0), true)
  assert.equal(normalizeAuthCode('၁၂၃၄၅၆', 'app', 5), '12345')
})

test('sms word/phrase codes keep their letters', () => {
  assert.equal(isTextCodeType('sms_word'), true)
  assert.equal(isTextCodeType('sms_phrase'), true)
  assert.equal(isTextCodeType('sms'), false)
  assert.equal(normalizeAuthCode('ab cd', 'sms_phrase', 0), 'ab cd')
  assert.equal(codeComplete('  ', 'sms_word', 0), false)
  assert.equal(codeComplete('word', 'sms_word', 0), true)
  assert.match(codeSentNotice('sms_word'), /SMS/)
  assert.match(codeSentNotice('email_required'), /email/)
})

test('login phone rejects letters instead of stripping them', () => {
  assert.ok(loginPhoneError('abc09123456789'))
  assert.ok(loginPhoneError('09+123456789'))
  assert.ok(loginPhoneError('++959123456789'))
  assert.equal(loginPhoneError('09123456789'), null)
  assert.equal(loginPhoneError('+95 9 1234 56789'), null)
  assert.equal(loginPhoneError('၀၉၁၂၃၄၅၆၇၈၉'), null)
  assert.ok(loginPhoneError('+95'))
})

import { qrWatchdogMs, withDeadline } from '../src/authcore.ts'

test('qr watchdog: first QR 30s, refresh 20s past expiry, clamped', () => {
  assert.equal(qrWatchdogMs(null, 1000), 30000)
  assert.equal(qrWatchdogMs(Number.NaN, 1000), 30000)
  assert.equal(qrWatchdogMs(31000, 1000), 50000)
  assert.equal(qrWatchdogMs(1000, 1000), 20000)
  assert.equal(qrWatchdogMs(0, 100000), 30000)
  assert.equal(qrWatchdogMs(1000000, 1000), 90000)
  assert.equal(qrWatchdogMs(1000, 100000), 5000)
})

test('withDeadline resolves fast value, falls back on hang', async () => {
  assert.equal(await withDeadline(Promise.resolve('me'), 1000, null), 'me')
  assert.equal(await withDeadline(new Promise(() => {}), 10, null), null)
  await assert.rejects(withDeadline(Promise.reject(new Error('x')), 1000, null))
})
