import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LinearInterpolator, OutOfRangeError } from '../js/interpolation.js';

/*
 * The numbers below are arbitrary test values for checking the maths.
 * They are NOT dose data. Expected values were worked out by hand.
 */

function assertClose(actual, expected, delta = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= delta,
    `expected ${expected}, got ${actual}`
  );
}

test('midpoint is interpolated', () => {
  const f = new LinearInterpolator([[0, 0], [10, 100]]);
  assertClose(f.interpolate(5), 50);
});

test('exact nodes return their own values', () => {
  const f = new LinearInterpolator([[0, 7], [2, 3], [4, 9]]);
  assertClose(f.interpolate(0), 7);
  assertClose(f.interpolate(2), 3);
  assertClose(f.interpolate(4), 9);
});

test('interpolates inside each segment of a multi-point table', () => {
  const f = new LinearInterpolator([[0, 7], [2, 3], [4, 9]]);
  assertClose(f.interpolate(1), 5);
  assertClose(f.interpolate(3), 6);
});

test('unsorted input is sorted', () => {
  const f = new LinearInterpolator([[10, 100], [0, 0]]);
  assertClose(f.interpolate(2.5), 25);
});

test('numeric strings from CSV are accepted', () => {
  const f = new LinearInterpolator([['0', '0'], ['4', '8']]);
  assertClose(f.interpolate(2), 4);
});

test('extrapolation above the range is refused', () => {
  const f = new LinearInterpolator([[0, 0], [10, 100]]);
  assert.throws(() => f.interpolate(10.5), OutOfRangeError);
});

test('extrapolation below the range is refused', () => {
  const f = new LinearInterpolator([[0, 0], [10, 100]]);
  assert.throws(() => f.interpolate(-0.1), OutOfRangeError);
});

test('range boundaries are inclusive', () => {
  const f = new LinearInterpolator([[0, 0], [10, 100]]);
  assert.equal(f.contains(0), true);
  assert.equal(f.contains(10), true);
  assert.equal(f.contains(10.0001), false);
  assert.equal(f.minX, 0);
  assert.equal(f.maxX, 10);
});

test('fewer than two points is rejected', () => {
  assert.throws(() => new LinearInterpolator([[0, 0]]), Error);
  assert.throws(() => new LinearInterpolator([]), Error);
});

test('duplicate x is rejected', () => {
  assert.throws(() => new LinearInterpolator([[1, 1], [1, 2]]), Error);
});

test('non-numeric value is rejected', () => {
  assert.throws(() => new LinearInterpolator([[0, 'abc'], [1, 2]]), Error);
  assert.throws(() => new LinearInterpolator([[0, ''], [1, 2]]), Error);
});

test('non-finite query is rejected', () => {
  const f = new LinearInterpolator([[0, 0], [10, 100]]);
  assert.throws(() => f.interpolate(NaN), TypeError);
  assert.throws(() => f.interpolate(Infinity), TypeError);
});

test('points getter returns a copy', () => {
  const f = new LinearInterpolator([[0, 0], [10, 100]]);
  const copy = f.points;
  copy[0][1] = 999;
  assertClose(f.interpolate(0), 0);
});