import assert from 'node:assert/strict';
import test from 'node:test';
import { timelineDragDelta, timelineTimeAtPointer, timelineEdgeVelocity } from '../src/utils/timelinePointerMath.ts';

test('a captured drag follows the same content position while the viewport scrolls in either direction', () => {
  assert.equal(timelineDragDelta(500, 550, 100, 300), 250);
  assert.equal(timelineDragDelta(500, 470, 300, 100), -230);
  assert.equal(timelineDragDelta(500, 500, 100, 350), 250);
});
test('scrubbing resolves the pointer position accurately across zoom and clamps to the project', () => {
  assert.equal(timelineTimeAtPointer(496, 96, 0, 80, 100), 5);
  assert.equal(timelineTimeAtPointer(496, 96, 400, 80, 100), 10);
  assert.equal(timelineTimeAtPointer(496, 96, 400, 40, 100), 20);
  assert.equal(timelineTimeAtPointer(50, 96, 0, 80, 100), 0);
  assert.equal(timelineTimeAtPointer(2000, 96, 400, 80, 10), 10);
});
test('edge scrolling accelerates toward either edge and stays bounded outside the viewport', () => {
  assert.equal(timelineEdgeVelocity(500, 100, 1000), 0);
  assert.ok(timelineEdgeVelocity(990, 100, 1000) > timelineEdgeVelocity(970, 100, 1000));
  assert.ok(timelineEdgeVelocity(110, 100, 1000) < 0);
  assert.equal(timelineEdgeVelocity(2000, 100, 1000), 700);
  assert.equal(timelineEdgeVelocity(-2000, 100, 1000), -700);
  assert.equal(timelineEdgeVelocity(0, 0, 0), 0);
});
