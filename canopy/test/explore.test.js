import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flightObstacles, flightPoint, roofHeightAt, segmentDistanceSquared, validateFlight } from '../src/explore.js';
import { calculateStructure } from '../src/physics.js';

const settings = { poles: 7, poleRadius: 1000, poleHeight: 700, domeRadius: 2000, domeHeight: 300, anchorRadius: 3500, spacing: 100, tension: 200000, cableLoad: 0.1, roofLoad: 0.05, connections: 'all', flightRadius: 20, flightAltitude: 30 };

test('segment clearance detects crossings and separated lines', () => {
  assert.equal(segmentDistanceSquared([0, 0, 0], [10, 0, 0], [5, -1, 0], [5, 1, 0]), 0);
  assert.equal(segmentDistanceSquared([0, 0, 0], [10, 0, 0], [0, 2, 0], [10, 2, 0]), 4);
  assert.equal(segmentDistanceSquared([0, 0, 0], [0, 0, 0], [0, 3, 0], [0, 3, 0]), 9);
});

test('default route clears the model and rejects an obstacle crossing', () => {
  const model = calculateStructure(settings);
  const obstacles = flightObstacles(settings, model, null, []);
  assert.equal(validateFlight(settings, null, obstacles), null);
  const [x, y, z] = flightPoint(settings, 0.25);
  const crossing = { start: [x, y - 10, z], end: [x, y + 10, z], radius: 0, label: 'test cable' };
  assert.match(validateFlight(settings, null, [...obstacles, crossing]), /test cable/);
});

test('flight rejects routes above the dome and interpolates simulated roof', () => {
  assert.match(validateFlight({ ...settings, flightAltitude: 300 }, null, []), /dome/);
  const roof = { roofVertices: [[0, 10, 0], [10, 20, 0], [0, 30, 10]], roofTriangles: [[0, 1, 2]] };
  assert.equal(roofHeightAt(settings, roof, 2.5, 2.5), 17.5);
  assert.equal(roofHeightAt(settings, roof, 15, 15), null);
});
