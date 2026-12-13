import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateStructure, solveEquilibrium } from '../src/simulation.js';

const near = (actual, expected, tolerance = 1e-5) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);
const element = (index, stiffness) => ({ stiffness, terms: [{ index, weight: 1 }] });
const defaults = { poles: 7, poleRadius: 1000, poleHeight: 700, domeRadius: 2000, domeHeight: 300, anchorRadius: 3500, spacing: 100, tension: 200000, cableLoad: 0.1, cableAxialRigidity: 10000000, roofLoad: 0.05, connections: 'all', domeType: 'membrane', membraneTension: 5000, hangerStiffness: 1000, hangerPretension: 100 };

test('coupled cable and roof springs reach the analytical equilibrium', () => {
  const result = solveEquilibrium(2, [element(0, 10), element(1, 20)], [
    { stiffness: 10, pretension: 6, terms: [{ index: 0, weight: 1 }, { index: 1, weight: -1 }] }
  ], [-0, -3]);
  assert.ok(result.converged);
  near(result.displacement[0], -0.3);
  near(result.displacement[1], 0);
});

test('a slack hanger cannot push the cable', () => {
  const result = solveEquilibrium(1, [element(0, 10)], [
    { stiffness: 10, pretension: 10, terms: [{ index: 0, weight: 1 }] }
  ], [-20]);
  assert.ok(result.converged);
  near(result.displacement[0], -2);
});

test('elastic cable displacement agrees with nonlinear two-segment equilibrium', () => {
  const dx = 50;
  const rise = 10;
  const horizontalTension = 500;
  const rigidity = 1000;
  const initialLength = Math.hypot(dx, rise);
  const restLength = initialLength / (1 + horizontalTension * initialLength / dx / rigidity);
  const cables = [
    { dx, referenceDz: -rise, restLength, rigidity, terms: [{ index: 0, weight: 1 }] },
    { dx, referenceDz: rise, restLength, rigidity, terms: [{ index: 0, weight: -1 }] }
  ];
  const extraLoad = 100;
  const result = solveEquilibrium(1, [], [], [-extraLoad], { cables, tolerance: 1e-8 });
  assert.ok(result.converged, result.reason);
  const initialVerticalForce = 2 * horizontalTension * rise / dx;
  let low = 0;
  let high = 100;
  for (let i = 0; i < 80; i++) {
    const displacement = (low + high) / 2;
    const vertical = rise + displacement;
    const length = Math.hypot(dx, vertical);
    const force = rigidity * (length - restLength) / restLength;
    if (2 * force * vertical / length < initialVerticalForce + extraLoad) low = displacement;
    else high = displacement;
  }
  near(-result.displacement[0], (low + high) / 2, 1e-5);
});

test('reports non-convergence instead of presenting it as equilibrium', () => {
  const result = solveEquilibrium(1, [element(0, 10)], [], [-10], { maxNewton: 0 });
  assert.equal(result.converged, false);
  assert.ok(result.relativeResidual > 0);
});

test('fixed-edge membrane responds to load and rigid roof stays fixed', () => {
  const membrane = simulateStructure(defaults);
  assert.ok(membrane.converged, membrane.reason);
  assert.ok(membrane.hangerCount > 0);
  assert.ok(membrane.maxRoofDisplacement > 0);
  assert.ok(membrane.relativeResidual <= 1e-5);
  const shell = simulateStructure({ ...defaults, domeType: 'shell' });
  assert.ok(shell.converged, shell.reason);
  assert.equal(shell.maxRoofDisplacement, 0);
  for (const vertex of shell.roofVertices.slice(-48)) near(vertex[1], 0);
});

test('zero incremental load leaves the reference shape unchanged', () => {
  const result = simulateStructure({ ...defaults, roofLoad: 0, hangerPretension: 0 });
  assert.ok(result.converged);
  assert.equal(result.maxRoofDisplacement, 0);
  assert.equal(result.maxHangerForce, 0);
  assert.equal(result.slackHangers, result.hangerCount);
});

test('changing cable axial rigidity changes the coupled equilibrium', () => {
  const flexible = simulateStructure({ ...defaults, cableAxialRigidity: 100000 });
  const stiff = simulateStructure({ ...defaults, cableAxialRigidity: 50000000 });
  assert.ok(flexible.converged, flexible.reason);
  assert.ok(stiff.converged, stiff.reason);
  assert.ok(stiff.maxTension > flexible.maxTension);
  assert.ok(stiff.maxRoofDisplacement < flexible.maxRoofDisplacement);
});

test('membrane-only center deflection agrees with the circular membrane solution', () => {
  const settings = { ...defaults, poles: 3, poleRadius: 300, poleHeight: 200, domeHeight: 1000,
    anchorRadius: 2100, spacing: 500, connections: 'neighbors', cableLoad: 0, hangerPretension: 0 };
  const result = simulateStructure(settings);
  assert.ok(result.converged);
  assert.equal(result.hangerCount, 0);
  const analytical = settings.roofLoad * settings.domeRadius ** 2 / (4 * settings.membraneTension);
  near(settings.domeHeight - result.roofVertices[0][1], analytical, analytical * 0.01);
});
