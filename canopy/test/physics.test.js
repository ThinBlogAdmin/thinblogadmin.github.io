import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateStructure, domeHeight, solveSpan } from '../src/physics.js';

const near = (actual, expected, tolerance = 1e-8) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);
const defaults = { poles: 7, poleRadius: 1000, poleHeight: 700, domeRadius: 2000, domeHeight: 300, anchorRadius: 3500, spacing: 100, tension: 200000, cableLoad: 0.1, roofLoad: 0.05, connections: 'all' };

test('uniform load produces the analytical parabolic sag', () => {
  const heights = solveSpan(100, 50, 50, 1000, 2, Array(11).fill(0));
  near(heights[5], 50 - 2 * 100 ** 2 / (8 * 1000));
  near(heights[0], 50);
  near(heights[10], 50);
});

test('a centered point load produces the analytical displacement', () => {
  const loads = Array(11).fill(0);
  loads[5] = 100;
  const heights = solveSpan(100, 50, 50, 1000, 0, loads);
  near(heights[5], 50 - 100 * 100 / (4 * 1000));
});

test('a load-free span between unequal supports is straight', () => {
  const heights = solveSpan(100, 0, 100, 1000, 0, Array(11).fill(0));
  heights.forEach((height, index) => near(height, index * 10));
});

test('dome and rope geometry respect counts and anchor radius', () => {
  const result = calculateStructure(defaults);
  assert.equal(result.ropes.length, 21);
  assert.ok(result.hangerCount > 0);
  near(result.loadPerHanger * result.hangerCount, Math.PI * defaults.domeRadius ** 2 * defaults.roofLoad);
  for (const rope of result.ropes) {
    for (const anchor of rope.anchors) near(Math.hypot(anchor.x, anchor.y), defaults.anchorRadius, 1e-6);
  }
  near(domeHeight(0, 0, 2000, 300), 300);
  assert.equal(domeHeight(2001, 0, 2000, 300), null);
});

test('neighbor mode has one rope per pole and invalid anchors are rejected', () => {
  assert.equal(calculateStructure({ ...defaults, connections: 'neighbors' }).ropes.length, 7);
  assert.throws(() => calculateStructure({ ...defaults, anchorRadius: 1500 }), /anchors/);
});

test('heavier roof increases sag and can invalidate hangers', () => {
  const light = calculateStructure({ ...defaults, roofLoad: 0 });
  const heavy = calculateStructure({ ...defaults, roofLoad: 2 });
  assert.ok(heavy.maxSag > light.maxSag);
  assert.ok(heavy.invalidHangers > 0);
});
