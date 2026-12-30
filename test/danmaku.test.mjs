import test from 'node:test'
import assert from 'node:assert/strict'
import { commentText, createDanmaku } from '../frontend/room/danmaku.js'
import { reactions, reactionFor } from '../frontend/room/reactions.js'
import { danmakuChars } from '../shared/limits.js'

test('live comments count emoji, retain joiners, and reject invisible or oversized input', () => {
  for (const bad of [undefined, null, 123, ['test'], ' \t\n', '\u200b\u202e\u200d', '\ufe0f']) {
    assert.equal(commentText(bad), '')
  }
  const full = '🌹'.repeat(danmakuChars)
  assert.equal(commentText(full), full)
  assert.equal(commentText(full + 'a'), '')
  assert.equal(commentText(' 👩‍🎤\n加油\u202e  '), '👩‍🎤 加油')
  const stage = createDanmaku()
  assert.equal(stage.send({ name: '' }, 'hi', assert.fail), false)
  assert.equal(stage.send({ name: 'a' }, full + 'a', assert.fail), false)
})
test('one built-in emoji per effect, with five density levels and no sound for text', () => {
  for (const [kind, [symbol]] of Object.entries(reactions)) {
    for (const n of [1, 2, 3, 4, 5, 6, 30])
      assert.deepEqual(reactionFor(symbol.repeat(n)), { kind, level: Math.min(n, 5) })
    assert.equal(reactionFor('hi' + symbol), undefined)
  }
  assert.equal(reactionFor('👏🔥'), undefined)
  assert.equal(reactionFor('🙂'), undefined)
})
