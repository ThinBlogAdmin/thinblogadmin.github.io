import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cableAxialRigidity, cableSelfWeight, checkStrength, effectiveArea, hangerProperties } from '../src/materials.js';
import { calculateStructure } from '../src/physics.js';
import { simulateStructure } from '../src/simulation.js';

const near = (actual, expected, tolerance = 1e-8) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);
const defaults = { poles: 7, poleRadius: 1000, poleHeight: 700, domeRadius: 2000, domeHeight: 300, anchorRadius: 3500, spacing: 100, tension: 200000, cableLoad: 0.1, cableAxialRigidity: 10000000, roofLoad: 0.05, connections: 'all', domeType: 'membrane', membraneTension: 5000, hangerStiffness: 1000, hangerPretension: 100 };

test('cable preset self-weight reflects density and effective area', () => {
  const steel = { ...defaults, cableMaterial: 'steel', cableDiameter: 100 };
  const carbon = { ...steel, cableMaterial: 'carbon' };
  near(cableSelfWeight(steel), 7850 * Math.PI * 0.1 ** 2 / 4 * 9.80665 / 1000);
  near(cableSelfWeight(carbon) / cableSelfWeight(steel), 1600 / 7850);
  near(cableSelfWeight({ ...steel, cableDiameter: 200 }) / cableSelfWeight(steel), 4);
  assert.ok(calculateStructure(steel).maxSag > calculateStructure(carbon).maxSag);
  assert.throws(() => cableSelfWeight({ ...steel, cableMaterial: 'unknown' }), /Unknown/);
  assert.throws(() => cableSelfWeight({ ...steel, cableMaterial: '__proto__' }), /Unknown/);
  near(cableAxialRigidity(steel), 160e6 * effectiveArea(100));
  near(cableAxialRigidity(carbon), 150e6 * effectiveArea(100));
});

test('strength utilization uses effective area and the selected factor', () => {
  const area = effectiveArea(100);
  const force = 1000 * area * 1000;
  const atLimit = checkStrength(force, 100, 2000, 2);
  near(atLimit.stressMPa, 1000);
  near(atLimit.utilization, 1);
  assert.equal(atLimit.exceeds, false);
  assert.equal(checkStrength(force * 1.01, 100, 2000, 2).exceeds, true);
  assert.throws(() => checkStrength(force, 100, 2000, 0), /factor/);
});
test('hanger material accounts for length, area and initial force', () => {
  const settings = { hangerMaterial: 'steel', hangerDiameter: 50, hangerPretension: 100 };
  const material = hangerProperties(settings, 200);
  const area = effectiveArea(50);
  const ea = 160e6 * area;
  const restLength = 200 / (1 + 100 / ea);
  near(material.stiffness, ea / restLength);
  near(material.weight, 7850 * area * restLength * 9.80665 / 1000);
  assert.ok(hangerProperties(settings, 100).stiffness > material.stiffness);
  assert.ok(hangerProperties({ ...settings, hangerMaterial: 'carbon' }, 200).weight < material.weight);
  assert.throws(() => hangerProperties({ ...settings, hangerDiameter: 0 }, 200), /diameter/);
});

test('material hangers change the coupled solution through stiffness and weight', () => {
  const steel = simulateStructure({ ...defaults, roofLoad: 0, hangerPretension: 0, hangerMaterial: 'steel', hangerDiameter: 50 });
  const carbon = simulateStructure({ ...defaults, roofLoad: 0, hangerPretension: 0, hangerMaterial: 'carbon', hangerDiameter: 50 });
  assert.ok(steel.converged, steel.reason);
  assert.ok(carbon.converged, carbon.reason);
  assert.ok(steel.maxRoofDisplacement > 0);
  assert.ok(carbon.maxRoofDisplacement > 0);
  assert.notEqual(steel.maxRoofDisplacement, carbon.maxRoofDisplacement);
});
