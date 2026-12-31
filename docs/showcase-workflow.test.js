import test from 'node:test';
import assert from 'node:assert/strict';
import { createShowcaseState, transition } from './showcase-workflow.js';

test('a count change is applied only after reviewer approval', () => {
  const initial = createShowcaseState();
  const detected = transition(initial, 'detect');
  assert.equal(detected.status, 'awaiting-review');
  assert.equal(detected.quantity, 8);

  const approved = transition(detected, 'approve');
  assert.equal(approved.status, 'approved');
  assert.equal(approved.quantity, 8);

  const applied = transition(approved, 'apply');
  assert.equal(applied.status, 'applied');
  assert.equal(applied.quantity, 5);
  assert.equal(initial.quantity, 8);
});

test('rejected or out-of-order actions cannot change showcase inventory', () => {
  const initial = createShowcaseState();
  assert.strictEqual(transition(initial, 'apply'), initial);

  const rejected = transition(transition(initial, 'detect'), 'reject');
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.quantity, 8);
  assert.strictEqual(transition(rejected, 'apply'), rejected);
});
