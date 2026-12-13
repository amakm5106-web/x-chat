import assert from 'node:assert/strict'
import { maskServiceText, maskedPreviewText, isServicePeer, SERVICE_PEER_ID } from '../src/previewcore.ts'

// Login codes in every common shape are masked.
assert.equal(maskServiceText('Login code: 12345. Do not give it to anyone.'), 'Login code: ••••. Do not give it to anyone.')
assert.equal(maskServiceText('code 12 345'), 'code ••••')
assert.equal(maskServiceText('code 123-45'), 'code ••••')
assert.equal(maskServiceText('code `987654`'), 'code `••••`')
assert.equal(maskServiceText('1234'), '••••')
// Short numbers (years are 4 digits and DO mask in service text —
// acceptable; 1-3 digit numbers stay).
assert.equal(maskServiceText('in 3 days'), 'in 3 days')
assert.equal(maskServiceText('no digits here'), 'no digits here')

// Only the service peer is masked; normal chats keep their text.
assert.equal(isServicePeer(SERVICE_PEER_ID), true)
assert.equal(isServicePeer(123, SERVICE_PEER_ID), true)
assert.equal(isServicePeer(123, 456), false)
assert.equal(isServicePeer(null, undefined), false)
assert.equal(maskedPreviewText('Login code: 12345', SERVICE_PEER_ID), 'Login code: ••••')
assert.equal(maskedPreviewText('phone 09123456789', 555), 'phone 09123456789')
assert.equal(maskedPreviewText('  spaced  ', 555), 'spaced')
assert.equal(maskedPreviewText(null, SERVICE_PEER_ID), '')
assert.equal(maskedPreviewText(undefined, 555), '')

console.log('previewcore ok')
