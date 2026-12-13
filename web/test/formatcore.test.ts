import assert from 'node:assert/strict'
import { parseFormatting } from '../src/formatcore.ts'

assert.deepEqual(parseFormatting('plain'), { text: 'plain' })
{
  const r = parseFormatting('a **bold** b')
  assert.equal(r.text, 'a bold b')
  assert.deepEqual(r.entities, [{ _: 'messageEntityBold', offset: 2, length: 4 }])
}
{
  const r = parseFormatting('||secret||')
  assert.equal(r.text, 'secret')
  assert.equal(r.entities?.[0]._ , 'messageEntitySpoiler')
}

{
  // Nested marks keep both entities, no literal stars left behind.
  const r = parseFormatting('**bold *italic***')
  assert.equal(r.text, 'bold italic')
  assert.deepEqual(r.entities, [
    { _: 'messageEntityBold', offset: 0, length: 11 },
    { _: 'messageEntityItalic', offset: 5, length: 6 },
  ])
}
{
  const r = parseFormatting('*italic **bold** end*')
  assert.equal(r.text, 'italic bold end')
  assert.deepEqual(r.entities, [
    { _: 'messageEntityItalic', offset: 0, length: 15 },
    { _: 'messageEntityBold', offset: 7, length: 4 },
  ])
}
{
  const r = parseFormatting('***both***')
  assert.equal(r.text, 'both')
  assert.deepEqual(r.entities?.map((e) => e._),
    ['messageEntityBold', 'messageEntityItalic'])
}
{
  // Code stays literal; unmatched opener leaves inner marks working.
  assert.equal(parseFormatting('`a **b** c`').text, 'a **b** c')
  const r = parseFormatting('**a *b*')
  assert.equal(r.text, '*a b*')
  assert.deepEqual(r.entities, [{ _: 'messageEntityItalic', offset: 1, length: 2 }])
}
console.log('formatcore tests passed')
