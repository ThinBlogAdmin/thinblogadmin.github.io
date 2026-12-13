import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { calculateStructure } from './physics.js';
import { cableAxialRigidity, cableSelfWeight, checkStrength, MATERIALS } from './materials.js';
import { flightObstacles, flightPoint, roofHeightAt, validateFlight } from './explore.js';
import { createLandscape, disposeGroup } from './landscape.js';
import './style.css';

const defaults = {
  poles: 7, poleRadius: 1000, poleHeight: 700, domeRadius: 1800, domeHeight: 300,
  anchorRadius: 2100, spacing: 120, tension: 20000, cableLoad: 0.1, roofLoad: 0.08,
  connections: 'all', domeType: 'membrane', membraneTension: 5000,
  hangerStiffness: 1000, hangerPretension: 100, exaggeration: 10,
  cableMaterial: 'carbon', hangerMaterial: 'carbon', cableDiameter: 100, hangerDiameter: 50,
  cableAxialRigidity: 10000000, cableStrength: 1400, hangerStrength: 1400, strengthFactor: 2,
  flightRadius: 70, flightAltitude: 70, flightDuration: 120, moveSpeed: 5,
  timeOfDay: 14, roofOpacity: 90, haze: 20, interiorDensity: 35, interiorLights: 40
};
let settings = { ...defaults };
let model;
let simulation = null;
let simulationWorker = null;
let viewMode = 'orbit';
let flight = null;
let recording = null;
let landscape;
let lastFrameTime = null;
const pressedKeys = new Set();
let looking = null;
let yaw = 0;
let pitch = 0;
let orbitPosition;
let orbitTarget;

const groups = [
  { title: 'Explore', subtitle: 'Camera & drone flight', controls: [
    ['flightRadius', 'Drone orbit radius', 5, 80, 5, '% of dome'],
    ['flightAltitude', 'Drone altitude', 5, 200, 5, 'm'],
    ['flightDuration', 'Flight duration', 5, 120, 5, 's'],
    ['moveSpeed', 'Walking speed', 1, 30, 1, 'm/s']
  ] },
  { title: 'Interior', subtitle: 'Lighting & landscape', controls: [
    ['timeOfDay', 'Time of day', 6, 20, 0.5, 'h'],
    ['roofOpacity', 'Dome opacity', 10, 90, 1, '%'],
    ['haze', 'Atmospheric haze', 0, 100, 5, '%'],
    ['interiorDensity', 'Landscape density', 0, 100, 5, '%'],
    ['interiorLights', 'Interior lighting', 0, 100, 5, '%']
  ] },
  { title: 'Structure', subtitle: 'Geometry & layout', controls: [
    ['poles', 'Number of poles', 3, 16, 1, ''],
    ['poleRadius', 'Pole circle radius', 300, 2500, 50, 'm'],
    ['poleHeight', 'Pole height', 200, 1500, 25, 'm'],
    ['anchorRadius', 'Anchor radius', 2100, 6000, 100, 'm']
  ] },
  { title: 'Dome', subtitle: 'Surface & shape', controls: [
    ['domeRadius', 'Base radius', 500, 3000, 50, 'm'],
    ['domeHeight', 'Dome rise', 50, 1000, 25, 'm']
  ] },
  { title: 'Cable system', subtitle: 'Connectivity & discretization', controls: [
    ['spacing', 'Hanger spacing', 50, 250, 10, 'm'],
    ['tension', 'Horizontal cable tension', 10000, 500000, 10000, 'kN'],
    ['cableDiameter', 'Effective cable diameter', 10, 500, 10, 'mm'],
    ['cableAxialRigidity', 'Cable axial rigidity EA', 100000, 50000000, 100000, 'kN'],
    ['cableStrength', 'Cable tensile strength', 100, 5000, 10, 'MPa'],
    ['cableLoad', 'Cable self-weight', 0, 5, 0.1, 'kN/m'],
    ['roofLoad', 'Roof load on plan area', 0, 0.5, 0.01, 'kPa']
  ] },
  { title: 'Simulation', subtitle: 'Fixed edge · vertical equilibrium', controls: [
    ['membraneTension', 'Membrane tension', 100, 20000, 100, 'kN/m'],
    ['hangerDiameter', 'Effective hanger diameter', 10, 500, 10, 'mm'],
    ['hangerStrength', 'Hanger tensile strength', 100, 5000, 10, 'MPa'],
    ['hangerStiffness', 'Hanger axial stiffness', 100, 10000, 100, 'kN/m'],
    ['hangerPretension', 'Initial hanger force', 0, 1000, 10, 'kN'],
    ['strengthFactor', 'Strength safety factor', 1, 5, 0.1, '×'],
    ['exaggeration', 'Deformation display scale', 1, 50, 1, '×']
  ] }
];
const format = (number, digits = 0) => new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(number);
const controlMarkup = (control) => {
  const [key, label, min, max, step, unit] = control;
  return `<label class="control"><span class="control-label"><span>${label}</span><output id="${key}-value"></output></span>
    <input type="range" id="${key}" min="${min}" max="${max}" step="${step}" value="${settings[key]}" data-unit="${unit}" aria-label="${label}"></label>`;
};
const materialMarkup = (key, label) => `<label class="select-label" for="${key}">${label}</label>
  <select id="${key}"><option value="custom">Custom</option><option value="steel">Steel (illustrative)</option><option value="carbon">Carbon-fibre composite (illustrative)</option></select>
  <p id="${key}-info" class="material-info"></p>`;

document.querySelector('#app').innerHTML = `
  <aside class="sidebar">
    <div class="brand"><div class="brand-mark">C<span>.</span></div><div><strong>CANOPY</strong><small>STRUCTURE STUDY</small></div><span class="brand-tag">BETA</span></div>
    <div class="sidebar-intro"><span class="eyebrow"><span class="live-dot"></span> PARAMETRIC MODEL</span><h1>Shape the<br><em>extraordinary.</em></h1><p>Explore a cable-supported dome at monumental scale.</p></div>
    <div class="control-scroll">
      ${groups.map((group, i) => `<section class="control-section"><div class="section-title"><span class="section-number">0${i + 1}</span><div><h2>${group.title}</h2><p>${group.subtitle}</p></div></div>
        ${group.title === 'Dome' ? `<label class="select-label" for="domeType">Surface model</label><select id="domeType"><option value="membrane">Tensioned membrane</option><option value="shell">Perfectly rigid dome</option></select>` : ''}
        ${group.title === 'Explore' ? `<label class="select-label" for="viewMode">View mode</label><select id="viewMode"><option value="orbit">Orbit overview</option><option value="firstperson">First person</option><option value="drone">Drone flight</option></select><div class="flight-actions"><button id="play-flight" disabled>▶ Play</button><button id="record-flight" disabled>● Record WebM</button><button id="stop-flight" disabled>■ Stop</button></div><p id="explore-status" class="explore-status" role="status">Choose a view to explore the dome.</p>` : ''}
        ${group.title === 'Cable system' ? `<label class="select-label" for="connections">Pole connections</label><select id="connections"><option value="all">Every pair of poles</option><option value="neighbors">Adjacent poles only</option></select>${materialMarkup('cableMaterial', 'Main cable material')}` : ''}
        ${group.title === 'Simulation' ? materialMarkup('hangerMaterial', 'Hanger material') : ''}
        ${group.controls.map(controlMarkup).join('')}</section>`).join('')}
      <div class="model-note"><strong>PRELIMINARY MODEL</strong><p>Vertical equilibrium with fixed poles, anchors and dome edge. Strength limits are illustrative, not proof of safety or a structural design.</p></div>
    </div>
    <div class="sidebar-footer"><button id="reset" class="reset-button">↺ &nbsp; Reset model</button><span>UNITS SHOWN PER CONTROL</span></div>
  </aside>
  <main class="workspace">
    <div id="viewport" aria-label="Interactive 3D view of the dome structure"></div>
    <header class="topbar"><div><span class="eyebrow">DESIGN EXPLORATION &nbsp; / &nbsp; 01</span><h2>Cable-supported dome</h2></div><div class="top-actions"><button id="simulate" class="simulate-button">▶ &nbsp; Run simulation</button><button id="save-settings" title="Save model settings">Save</button><button id="load-settings" title="Load model settings">Load</button><input id="settings-file" type="file" accept=".json,application/json" hidden><button id="capture" title="Save an image of the 3D view">↓ &nbsp; Export image</button></div></header>
    <div class="view-label"><span>01</span><div><span id="view-title">ISOMETRIC VIEW</span><small id="view-caption">ORBIT TO EXPLORE</small></div></div>
    <div class="view-key"><span><i class="key-pole"></i> POLES</span><span><i class="key-rope"></i> MAIN CABLES</span><span><i class="key-hanger"></i> HANGERS</span><span><i class="key-slack"></i> SLACK / INVALID</span></div>
    <div class="bottom-panel">
      <div class="panel-heading"><div><span class="eyebrow">STRUCTURAL OVERVIEW</span><h3 id="results-title">Model preview</h3></div><div class="panel-actions"><span id="results-label" class="calc-label">PREVIEW · NOT SIMULATED</span><button id="toggle-results" aria-controls="result-metrics" aria-expanded="true">Hide results</button></div></div>
      <div class="metrics" id="result-metrics">
        <div><span id="label-ropes">MAIN CABLES</span><strong id="metric-ropes">—</strong><small id="detail-ropes">pole-to-pole connections</small></div>
        <div><span id="label-hangers">HANGERS</span><strong id="metric-hangers">—</strong><small id="detail-hangers">sampled attachment points</small></div>
        <div><span id="label-sag">MAX. CABLE SAG</span><strong id="metric-sag">—</strong><small id="detail-sag">below support chord</small></div>
        <div><span id="label-tension">MAX. CABLE TENSION</span><strong id="metric-tension">—</strong><small id="detail-tension">approx. resultant</small></div>
      </div>
      <div id="strength-checks" role="status" hidden></div>
      <div id="warnings" role="status"></div>
    </div>
    <div class="navigation-hint" id="navigation-hint"><span>↖</span> DRAG TO ORBIT <b>·</b> SCROLL TO ZOOM</div>
  </main>`;

for (const key of ['domeType', 'connections', 'cableMaterial', 'hangerMaterial']) {
  document.querySelector(`#${key}`).value = settings[key];
}

const viewport = document.querySelector('#viewport');
const resultsPanel = document.querySelector('.bottom-panel');
const toggleResults = document.querySelector('#toggle-results');
function setResultsExpanded(expanded) {
  resultsPanel.classList.toggle('is-collapsed', !expanded);
  toggleResults.setAttribute('aria-expanded', String(expanded));
  toggleResults.textContent = expanded ? 'Hide results' : 'Show results';
}
setResultsExpanded(!window.matchMedia('(max-height: 760px)').matches);
toggleResults.addEventListener('click', () => setResultsExpanded(toggleResults.getAttribute('aria-expanded') !== 'true'));
const scene = new THREE.Scene();
scene.background = new THREE.Color('#cddfdc');
scene.fog = new THREE.FogExp2('#cddfdc', 0.00002);
const camera = new THREE.PerspectiveCamera(36, 1, 1, 50000);
camera.position.set(7600, 5700, 8800);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
viewport.appendChild(renderer.domElement);
renderer.domElement.tabIndex = 0;
renderer.domElement.setAttribute('aria-label', '3D viewport; focus and use WASD in first-person mode');
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.target.set(0, 180, 0);
orbit.enableDamping = true;
orbit.minDistance = 1500;
orbit.maxDistance = 20000;
orbit.maxPolarAngle = Math.PI / 2 - 0.025;
const hemisphere = new THREE.HemisphereLight('#f9fffa', '#81957a', 2.2);
scene.add(hemisphere);
const sunlight = new THREE.DirectionalLight('#ffffff', 2.1);
sunlight.castShadow = true;
sunlight.shadow.mapSize.set(2048, 2048);
sunlight.shadow.bias = -0.00015;
scene.add(sunlight);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), new THREE.MeshStandardMaterial({ color: '#aebba6', roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(12000, 48, '#bbc5bb', '#c9d1c8');
grid.material.transparent = true;
grid.material.opacity = 0.34;
grid.position.y = -0.1;
scene.add(grid);
const modelGroup = new THREE.Group();
scene.add(modelGroup);
landscape = createLandscape(settings);
scene.add(landscape.group);

function applyLighting() {
  const day = Math.max(0, Math.sin(Math.PI * (settings.timeOfDay - 6) / 14));
  const warmth = 1 - day;
  const color = new THREE.Color('#cadfdd').lerp(new THREE.Color('#ddbba2'), warmth * 0.7);
  scene.background.copy(color);
  scene.fog.color.copy(color);
  scene.fog.density = settings.haze * 0.000001;
  const angle = Math.PI * (settings.timeOfDay - 6) / 14;
  sunlight.position.set(Math.cos(angle) * 6500, 500 + day * 7000, Math.sin(angle) * 3500);
  sunlight.color.set('#ffffff').lerp(new THREE.Color('#ffbb7a'), warmth * 0.55);
  sunlight.intensity = 0.35 + day * 1.8;
  hemisphere.intensity = 0.5 + day * 1.5;
  const extent = settings.domeRadius * 1.2;
  Object.assign(sunlight.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: 10, far: 20000 });
  sunlight.shadow.camera.updateProjectionMatrix();
  for (const light of landscape.lights) light.intensity = settings.interiorLights * 30;
}

function rebuildLandscape() {
  scene.remove(landscape.group);
  disposeGroup(landscape.group);
  landscape = createLandscape(settings);
  scene.add(landscape.group);
  applyLighting();
}
applyLighting();

function lineSegments(vertices, color, opacity = 1) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
}

function addCircle(radius, height, color, opacity) {
  const vertices = [];
  for (let i = 0; i < 128; i++) {
    for (const t of [i, i + 1]) {
      const angle = 2 * Math.PI * t / 128;
      vertices.push(radius * Math.cos(angle), height, radius * Math.sin(angle));
    }
  }
  modelGroup.add(lineSegments(vertices, color, opacity));
}

function clearModel() {
  while (modelGroup.children.length) {
    const object = modelGroup.children[0];
    modelGroup.remove(object);
    object.traverse((child) => {
      child.geometry?.dispose();
      if (Array.isArray(child.material)) child.material.forEach((material) => material.dispose());
      else child.material?.dispose();
    });
  }
}

function drawModel(result) {
  clearModel();
  const deformationScale = viewMode === 'orbit' ? settings.exaggeration : 1;
  const poleMaterial = new THREE.MeshStandardMaterial({ color: '#304942', metalness: 0.35, roughness: 0.55 });
  const poleGeometry = new THREE.CylinderGeometry(8, 13, settings.poleHeight, 10);
  for (const pole of result.poles) {
    const tower = new THREE.Mesh(poleGeometry.clone(), poleMaterial.clone());
    tower.position.set(pole.x, settings.poleHeight / 2, pole.y);
    tower.castShadow = true;
    modelGroup.add(tower);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(20, 10, 8), new THREE.MeshStandardMaterial({ color: '#ce744c' }));
    cap.position.set(pole.x, settings.poleHeight, pole.y);
    modelGroup.add(cap);
  }
  poleGeometry.dispose();
  poleMaterial.dispose();

  let roofGeometry;
  const roofLines = [];
  if (simulation) {
    roofGeometry = new THREE.BufferGeometry();
    const displayedVertices = simulation.roofVertices.map((vertex, i) => [
      vertex[0],
      simulation.roofReference[i][1] + (vertex[1] - simulation.roofReference[i][1]) * deformationScale,
      vertex[2]
    ]);
    roofGeometry.setAttribute('position', new THREE.Float32BufferAttribute(displayedVertices.flat(), 3));
    roofGeometry.setIndex(simulation.roofTriangles.flat());
    roofGeometry.computeVertexNormals();
    for (const [a, b, c] of simulation.roofTriangles) {
      roofLines.push(...displayedVertices[a], ...displayedVertices[b], ...displayedVertices[b], ...displayedVertices[c], ...displayedVertices[c], ...displayedVertices[a]);
    }
  } else {
    roofGeometry = new THREE.SphereGeometry(1, 96, 36, 0, Math.PI * 2, 0, Math.PI / 2);
  }
  const roof = new THREE.Mesh(roofGeometry, new THREE.MeshStandardMaterial({
    color: settings.domeType === 'membrane' ? '#b5cfc4' : '#a9bdba',
    roughness: settings.domeType === 'membrane' ? 0.8 : 0.42,
    metalness: settings.domeType === 'membrane' ? 0 : 0.22,
    transparent: true, opacity: settings.roofOpacity / 100,
    side: THREE.DoubleSide, depthWrite: false
  }));
  if (!simulation) roof.scale.set(settings.domeRadius, settings.domeHeight, settings.domeRadius);
  modelGroup.add(roof);

  const addSegment = (a, b) => roofLines.push(...a, ...b);
  for (let ring = 1; !simulation && ring <= 8; ring++) {
    const phi = Math.PI / 2 * ring / 8;
    for (let i = 0; i < 96; i++) {
      const point = (angle) => [settings.domeRadius * Math.sin(phi) * Math.cos(angle), settings.domeHeight * Math.cos(phi) + 1, settings.domeRadius * Math.sin(phi) * Math.sin(angle)];
      addSegment(point(2 * Math.PI * i / 96), point(2 * Math.PI * (i + 1) / 96));
    }
  }
  for (let spoke = 0; !simulation && spoke < 24; spoke++) {
    const angle = 2 * Math.PI * spoke / 24;
    for (let i = 0; i < 24; i++) {
      const point = (phi) => [settings.domeRadius * Math.sin(phi) * Math.cos(angle), settings.domeHeight * Math.cos(phi) + 1, settings.domeRadius * Math.sin(phi) * Math.sin(angle)];
      addSegment(point(Math.PI / 2 * i / 24), point(Math.PI / 2 * (i + 1) / 24));
    }
  }
  modelGroup.add(lineSegments(roofLines, '#5d8d80', 0.35));
  addCircle(settings.domeRadius, 2, '#4e7e6f', 0.8);
  addCircle(settings.anchorRadius, 0, '#acb9aa', 0.5);

  const cableVertices = [];
  const hangerVertices = [];
  const invalidVertices = [];
  for (const [ropeIndex, rope] of result.ropes.entries()) {
    for (const [spanIndex, span] of rope.spans.entries()) {
      const simulatedSpan = simulation?.ropeResults[ropeIndex][spanIndex];
      const heights = simulatedSpan ? simulatedSpan.heights.map((height, i) =>
        span.unloaded[i] + (height - span.unloaded[i]) * deformationScale) : span.heights;
      const hangers = simulatedSpan ? simulatedSpan.hangers.map((hanger) => ({
        ...hanger, roof: hanger.referenceRoof + (hanger.roof - hanger.referenceRoof) * deformationScale
      })) : span.hangers;
      for (let i = 0; i < span.points.length - 1; i++) {
        cableVertices.push(span.points[i].x, heights[i], span.points[i].y, span.points[i + 1].x, heights[i + 1], span.points[i + 1].y);
      }
      for (const hanger of hangers) {
        const point = span.points[hanger.index];
        (hanger.valid ? hangerVertices : invalidVertices).push(point.x, heights[hanger.index], point.y, point.x, hanger.roof, point.y);
      }
    }
  }
  modelGroup.add(lineSegments(cableVertices, '#344c43'));
  modelGroup.add(lineSegments(hangerVertices, '#b36d49', 0.78));
  modelGroup.add(lineSegments(invalidVertices, '#d13b35'));
}

function update() {
  for (const group of groups) for (const [key, , , , , unit] of group.controls) {
    document.querySelector(`#${key}-value`).textContent = `${format(settings[key], 2)} ${unit}`;
  }
  const warnings = document.querySelector('#warnings');
  try {
    const presetCable = settings.cableMaterial !== 'custom';
    const presetHanger = settings.hangerMaterial !== 'custom';
    document.querySelector('#cableDiameter').disabled = !presetCable;
    document.querySelector('#cableLoad').disabled = presetCable;
    document.querySelector('#cableAxialRigidity').disabled = presetCable;
    document.querySelector('#cableStrength').disabled = !presetCable;
    document.querySelector('#hangerDiameter').disabled = !presetHanger;
    document.querySelector('#hangerStiffness').disabled = presetHanger;
    document.querySelector('#hangerStrength').disabled = !presetHanger;
    if (presetCable) document.querySelector('#cableLoad-value').textContent = `${format(cableSelfWeight(settings), 3)} kN/m (derived)`;
    if (presetCable) document.querySelector('#cableAxialRigidity-value').textContent = `${format(cableAxialRigidity(settings))} kN (derived)`;
    if (presetHanger) document.querySelector('#hangerStiffness-value').textContent = 'Derived per hanger';
    for (const [key, preset] of [['cableMaterial', presetCable], ['hangerMaterial', presetHanger]]) {
      const property = MATERIALS[settings[key]];
      document.querySelector(`#${key}-info`).textContent = preset
        ? key === 'cableMaterial'
          ? `${format(property.density)} kg/m³; ${property.modulusGPa} GPa. Effective solid area; strength is adjustable.`
          : `${format(property.density)} kg/m³; ${property.modulusGPa} GPa. Effective solid area; weight included in simulation.`
        : key === 'cableMaterial' ? 'Enter self-weight and axial rigidity below; strength is not checked.' : 'Use the constant stiffness below; weight and strength are not checked.';
    }
    model = calculateStructure(settings);
    drawModel(model);
    if (simulation) {
      showSimulation();
      return;
    }
    document.querySelector('#strength-checks').hidden = true;
    document.querySelector('#results-title').textContent = 'Model preview';
    document.querySelector('#results-label').textContent = 'PREVIEW · NOT SIMULATED';
    const labels = {
      ropes: ['MAIN CABLES', 'pole-to-pole connections'],
      hangers: ['HANGERS', 'sampled attachment points'],
      sag: ['MAX. CABLE SAG', 'below support chord'],
      tension: ['MAX. CABLE TENSION', 'approx. resultant']
    };
    for (const [key, [title, detail]] of Object.entries(labels)) {
      document.querySelector(`#label-${key}`).textContent = title;
      document.querySelector(`#detail-${key}`).textContent = detail;
    }
    document.querySelector('#metric-ropes').textContent = format(model.ropes.length);
    document.querySelector('#metric-hangers').textContent = format(model.hangerCount);
    document.querySelector('#metric-sag').innerHTML = `${format(model.maxSag, 1)} <small>m</small>`;
    document.querySelector('#metric-tension').innerHTML = `${format(model.maxTension)} <small>kN</small>`;
    const issues = [];
    if (!model.hangerCount) issues.push('No eligible hanger locations: roof load is not supported.');
    if (model.invalidHangers) issues.push(`${format(model.invalidHangers)} loaded hanger(s) would need to push; this load case is infeasible.`);
    if (model.roofCrossings) issues.push(`Cables intersect the fixed dome at ${format(model.roofCrossings)} sampled points.`);
    if (model.belowGround) issues.push(`Cables pass below ground at ${format(model.belowGround)} sampled points.`);
    warnings.className = issues.length ? 'warning warning-error' : 'warning';
    warnings.textContent = issues.length ? `Preview only. ${issues.join(' ')}` : 'Preview only: run the simulation to calculate coupled roof and hanger forces.';
  } catch (error) {
    model = null;
    clearModel();
    document.querySelector('#strength-checks').hidden = true;
    for (const id of ['ropes', 'hangers', 'sag', 'tension']) document.querySelector(`#metric-${id}`).textContent = '—';
    warnings.className = 'warning warning-error';
    warnings.textContent = error.message;
  }
}

function showSimulation() {
  document.querySelector('#results-title').textContent = 'Static equilibrium';
  document.querySelector('#results-label').textContent = 'CONVERGED · PRELIMINARY';
  const metrics = {
    ropes: ['ROOF DISPLACEMENT', `${format(simulation.maxRoofDisplacement, 2)} <small>m</small>`, 'maximum absolute vertical'],
    hangers: ['PEAK HANGER FORCE', `${format(simulation.maxHangerForce)} <small>kN</small>`, 'tension-only springs'],
    sag: ['SLACK HANGERS', format(simulation.slackHangers), `of ${format(simulation.hangerCount)} hangers`],
    tension: ['MAX. CABLE TENSION', `${format(simulation.maxTension)} <small>kN</small>`, 'elastic cable elements']
  };
  for (const [key, [title, value, detail]] of Object.entries(metrics)) {
    document.querySelector(`#label-${key}`).textContent = title;
    document.querySelector(`#metric-${key}`).innerHTML = value;
    document.querySelector(`#detail-${key}`).textContent = detail;
  }
  const issues = [];
  if (!simulation.hangerCount) issues.push('No hanger attachments were found.');
  if (simulation.intersections) issues.push(`Cable–roof intersections at ${format(simulation.intersections)} sampled points.`);
  if (simulation.belowGround) issues.push(`Cable below ground at ${format(simulation.belowGround)} sampled points.`);
  if (simulation.slackCableSegments) issues.push(`${format(simulation.slackCableSegments)} main cable segment(s) are slack.`);
  if (simulation.roofBelowGround) issues.push(`Roof below ground at ${format(simulation.roofBelowGround)} mesh nodes; ground contact is not modeled.`);
  if (simulation.maxRoofDisplacement > settings.domeHeight * 0.1) issues.push('Roof displacement exceeds 10% of the dome rise; the linear approximation may be unreliable.');
  const checks = [
    ['Main cable', settings.cableMaterial, simulation.maxTension, settings.cableDiameter, settings.cableStrength],
    ['Hanger', settings.hangerMaterial, simulation.maxHangerForce, settings.hangerDiameter, settings.hangerStrength]
  ];
  let exceeded = false;
  const checkLines = checks.map(([label, material, force, diameter, strength]) => {
    if (material === 'custom') return `${label}: not checked (custom material).`;
    if (label === 'Hanger' && !simulation.hangerCount) return 'Hanger: not checked (no hangers).';
    const result = checkStrength(force, diameter, strength, settings.strengthFactor);
    exceeded ||= result.exceeds;
    return `${label}: ${result.exceeds ? 'EXCEEDS' : 'within'} assumed limit — ${format(result.stressMPa)} / ${format(result.allowableMPa)} MPa (${format(result.utilization * 100, 1)}%).`;
  });
  const strengthChecks = document.querySelector('#strength-checks');
  strengthChecks.hidden = false;
  strengthChecks.className = exceeded ? 'strength-checks strength-exceeded' : 'strength-checks';
  strengthChecks.textContent = `${checkLines.join(' ')} Illustrative only; not a safety certification.`;
  const warnings = document.querySelector('#warnings');
  warnings.className = issues.length ? 'warning warning-error' : 'warning';
  const scale = viewMode === 'orbit' ? settings.exaggeration : 1;
  warnings.textContent = `${issues.join(' ')} Residual ${simulation.relativeResidual.toExponential(2)}; display deformation ${scale}×${scale > 1 ? ' (may create apparent clashes)' : ''}. Vertical-only approximation; not for design.`;
}

function exploreStatus(message, error = false) {
  const status = document.querySelector('#explore-status');
  status.textContent = message;
  status.classList.toggle('explore-error', error);
}

function cancelFlight(reason) {
  const wasFlying = Boolean(flight);
  flight = null;
  document.querySelector('#stop-flight').disabled = true;
  if (recording && !recording.completed) {
    recording.cancelled = true;
    if (recording.recorder.state !== 'inactive') recording.recorder.stop();
  }
  if (wasFlying && reason) exploreStatus(reason);
}

function positionDrone(progress) {
  const position = flightPoint(settings, progress);
  const target = flightPoint(settings, progress + 0.045);
  camera.position.set(...position);
  camera.lookAt(target[0], target[1] + Math.min(20, settings.domeHeight * 0.08), target[2]);
}

function setViewMode(next) {
  if (!model) {
    document.querySelector('#viewMode').value = viewMode;
    exploreStatus('Fix the model dimensions before changing view.', true);
    return;
  }
  if (next === 'firstperson') {
    const height = roofHeightAt(settings, simulation, 0, 0);
    if (height === null || height < 2.2) {
      document.querySelector('#viewMode').value = viewMode;
      exploreStatus('The dome is too low at the starting point for first-person view.', true);
      return;
    }
  }
  cancelFlight('Flight cancelled because the view changed.');
  if (viewMode === 'orbit') {
    orbitPosition = camera.position.clone();
    orbitTarget = orbit.target.clone();
  }
  viewMode = next;
  pressedKeys.clear();
  looking = null;
  orbit.enabled = next === 'orbit';
  document.querySelector('#play-flight').disabled = next !== 'drone';
  document.querySelector('#record-flight').disabled = next !== 'drone';
  camera.near = next === 'orbit' ? 1 : 0.1;
  camera.fov = next === 'orbit' ? 36 : 65;
  camera.updateProjectionMatrix();
  if (next === 'orbit') {
    if (orbitPosition && orbitTarget) {
      camera.position.copy(orbitPosition);
      orbit.target.copy(orbitTarget);
    }
    orbit.update();
    document.querySelector('#view-title').textContent = 'ISOMETRIC VIEW';
    document.querySelector('#view-caption').textContent = 'ORBIT TO EXPLORE';
    document.querySelector('#navigation-hint').textContent = 'DRAG TO ORBIT · SCROLL TO ZOOM';
    exploreStatus('Choose a view to explore the dome.');
  } else if (next === 'firstperson') {
    camera.position.set(0, 1.7, 0);
    yaw = 0;
    pitch = 0.12;
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    renderer.domElement.focus();
    document.querySelector('#view-title').textContent = 'FIRST-PERSON VIEW';
    document.querySelector('#view-caption').textContent = '1× MODEL SCALE';
    document.querySelector('#navigation-hint').textContent = 'WASD TO MOVE · DRAG TO LOOK';
    exploreStatus('Click the viewport, drag to look, and use WASD or arrow keys to move.');
  } else {
    positionDrone(0);
    document.querySelector('#view-title').textContent = 'DRONE VIEW';
    document.querySelector('#view-caption').textContent = '1× MODEL SCALE';
    document.querySelector('#navigation-hint').textContent = 'PLAY OR RECORD THE DRONE FLIGHT';
    exploreStatus('Set the radius and altitude, then play or record the flight.');
  }
  update();
}

document.querySelector('#viewMode').addEventListener('change', (event) => setViewMode(event.target.value));
renderer.domElement.addEventListener('pointerdown', (event) => {
  if (viewMode !== 'firstperson' || event.button !== 0) return;
  renderer.domElement.focus();
  renderer.domElement.setPointerCapture(event.pointerId);
  looking = { x: event.clientX, y: event.clientY };
});
renderer.domElement.addEventListener('pointermove', (event) => {
  if (viewMode !== 'firstperson' || !looking) return;
  yaw -= (event.clientX - looking.x) * 0.003;
  pitch = THREE.MathUtils.clamp(pitch - (event.clientY - looking.y) * 0.003, -1.45, 1.45);
  looking = { x: event.clientX, y: event.clientY };
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
});
for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  renderer.domElement.addEventListener(eventName, () => { looking = null; });
}
renderer.domElement.addEventListener('keydown', (event) => {
  if (viewMode !== 'firstperson') return;
  const key = event.key.toLowerCase();
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
    event.preventDefault();
    pressedKeys.add(key);
  }
});
window.addEventListener('keyup', (event) => pressedKeys.delete(event.key.toLowerCase()));
window.addEventListener('blur', () => pressedKeys.clear());
renderer.domElement.addEventListener('blur', () => pressedKeys.clear());

function moveFirstPerson(delta) {
  const forward = Number(pressedKeys.has('w') || pressedKeys.has('arrowup')) - Number(pressedKeys.has('s') || pressedKeys.has('arrowdown'));
  const right = Number(pressedKeys.has('d') || pressedKeys.has('arrowright')) - Number(pressedKeys.has('a') || pressedKeys.has('arrowleft'));
  if (!forward && !right) return;
  const length = Math.hypot(forward, right);
  const distance = settings.moveSpeed * delta / length;
  const x = camera.position.x + (right * Math.cos(yaw) - forward * Math.sin(yaw)) * distance;
  const z = camera.position.z + (-forward * Math.cos(yaw) - right * Math.sin(yaw)) * distance;
  if (Math.hypot(x, z) > settings.domeRadius - 3) return;
  const roof = roofHeightAt(settings, simulation, x, z);
  if (roof === null || roof < 2.2) return;
  if (model.poles.some((pole) => Math.hypot(x - pole.x, z - pole.y) < 14)) return;
  if (landscape.obstacles.some((object) => Math.hypot(x - object.x, z - object.z) < object.radius + 1)) return;
  camera.position.set(x, 1.7, z);
}

function startFlight(shouldRecord) {
  if (viewMode !== 'drone') return;
  if (!model) {
    exploreStatus('Fix the model dimensions before starting a flight.', true);
    return;
  }
  if (flight || recording) {
    exploreStatus('A flight or recording is already in progress.', true);
    return;
  }
  const obstacles = flightObstacles(settings, model, simulation, landscape.obstacles);
  const problem = validateFlight(settings, simulation, obstacles);
  if (problem) {
    exploreStatus(problem, true);
    return;
  }
  if (shouldRecord) {
    if (typeof MediaRecorder === 'undefined' || typeof renderer.domElement.captureStream !== 'function') {
      exploreStatus('WebM recording is not supported by this browser.', true);
      return;
    }
    let stream;
    try {
      const formats = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      const mimeType = formats.find((format) => MediaRecorder.isTypeSupported(format));
      if (!mimeType) throw new Error('No supported WebM encoder was found.');
      stream = renderer.domElement.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8000000 });
      const state = { recorder, stream, chunks: [], completed: false, cancelled: false, error: null };
      recording = state;
      recorder.ondataavailable = (event) => { if (event.data.size) state.chunks.push(event.data); };
      recorder.onerror = (event) => {
        state.error = event.error?.message || 'The video encoder failed.';
        flight = null;
        document.querySelector('#stop-flight').disabled = true;
        if (recorder.state !== 'inactive') recorder.stop();
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (recording === state) recording = null;
        if (state.error) {
          exploreStatus(`Recording failed: ${state.error}`, true);
        } else if (state.completed && !state.cancelled) {
          const blob = new Blob(state.chunks, { type: mimeType });
          if (!blob.size) {
            exploreStatus('Recording failed: the browser returned an empty video.', true);
            return;
          }
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = 'canopy-drone-flight.webm';
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 2000);
          exploreStatus('Recording complete. The WebM download has started.');
        }
      };
      recorder.start(500);
    } catch (error) {
      if (stream) stream.getTracks().forEach((track) => track.stop());
      recording = null;
      exploreStatus(`Could not start recording: ${error.message}`, true);
      return;
    }
  }
  flight = { start: performance.now(), duration: settings.flightDuration * 1000, recording: shouldRecord };
  document.querySelector('#stop-flight').disabled = false;
  positionDrone(0);
  exploreStatus(shouldRecord ? 'Recording the real-time flight. Changing the model cancels it.' : 'Playing the drone flight.');
}

document.querySelector('#play-flight').addEventListener('click', () => startFlight(false));
document.querySelector('#record-flight').addEventListener('click', () => startFlight(true));
document.querySelector('#stop-flight').addEventListener('click', () => cancelFlight('Flight stopped; incomplete recordings are discarded.'));

function invalidateSimulation() {
  cancelFlight('Flight cancelled because the model changed.');
  simulation = null;
  if (simulationWorker) {
    simulationWorker.terminate();
    simulationWorker = null;
  }
  document.querySelector('#simulate').disabled = false;
  document.querySelector('#simulate').textContent = '▶  Run simulation';
}

document.querySelector('#simulate').addEventListener('click', () => {
  if (!model) return;
  invalidateSimulation();
  const button = document.querySelector('#simulate');
  button.disabled = true;
  button.textContent = 'Calculating…';
  document.querySelector('#results-label').textContent = 'SOLVING EQUILIBRIUM';
  document.querySelector('#strength-checks').hidden = true;
  document.querySelector('#warnings').className = 'warning';
  document.querySelector('#warnings').textContent = 'Calculating static equilibrium; changing a model input cancels this run.';
  try {
    const worker = new Worker(new URL('./simulation-worker.js', import.meta.url), { type: 'module' });
    simulationWorker = worker;
    worker.onmessage = ({ data }) => {
      if (worker !== simulationWorker) return;
      worker.terminate();
      simulationWorker = null;
      button.disabled = false;
      button.textContent = '▶  Run simulation';
      if (data.error || !data.result.converged) {
        update();
        const warnings = document.querySelector('#warnings');
        warnings.className = 'warning warning-error';
        warnings.textContent = data.error ? `Simulation failed: ${data.error}` :
          `Simulation did not converge: ${data.result.reason} Residual ${data.result.relativeResidual.toExponential(2)}.`;
        return;
      }
      cancelFlight('Flight cancelled because the simulation result changed.');
      simulation = data.result;
      update();
    };
    worker.onerror = (event) => {
      if (worker !== simulationWorker) return;
      invalidateSimulation();
      update();
      const warnings = document.querySelector('#warnings');
      warnings.className = 'warning warning-error';
      warnings.textContent = `Simulation worker failed: ${event.message}`;
    };
    worker.postMessage({ ...settings });
  } catch (error) {
    invalidateSimulation();
    document.querySelector('#results-label').textContent = 'PREVIEW · NOT SIMULATED';
    document.querySelector('#warnings').className = 'warning warning-error';
    document.querySelector('#warnings').textContent = `Could not start simulation: ${error.message}`;
  }
});

for (const group of groups) for (const [key] of group.controls) {
  document.querySelector(`#${key}`).addEventListener('input', (event) => {
    settings[key] = Number(event.target.value);
    const visualOnly = ['exaggeration', 'cableStrength', 'hangerStrength', 'strengthFactor', 'flightRadius',
      'flightAltitude', 'flightDuration', 'moveSpeed', 'timeOfDay', 'roofOpacity', 'haze', 'interiorDensity', 'interiorLights'];
    if (!visualOnly.includes(key)) invalidateSimulation();
    if (['flightRadius', 'flightAltitude', 'flightDuration', 'interiorDensity'].includes(key)) {
      cancelFlight('Flight cancelled because its path or landscape changed.');
    }
    if (['domeRadius', 'interiorDensity', 'flightRadius'].includes(key)) rebuildLandscape();
    else if (['timeOfDay', 'haze', 'interiorLights'].includes(key)) applyLighting();
    update();
    if (viewMode === 'drone' && ['domeRadius', 'flightRadius', 'flightAltitude'].includes(key)) positionDrone(0);
  });
}
for (const key of ['domeType', 'connections', 'cableMaterial', 'hangerMaterial']) {
  document.querySelector(`#${key}`).addEventListener('change', (event) => {
    settings[key] = event.target.value;
    if ((key === 'cableMaterial' || key === 'hangerMaterial') && settings[key] !== 'custom') {
      const strengthKey = key === 'cableMaterial' ? 'cableStrength' : 'hangerStrength';
      settings[strengthKey] = MATERIALS[settings[key]].strengthMPa;
      document.querySelector(`#${strengthKey}`).value = settings[strengthKey];
    }
    invalidateSimulation();
    update();
  });
}
document.querySelector('#reset').addEventListener('click', () => {
  invalidateSimulation();
  settings = { ...defaults };
  for (const key of Object.keys(settings)) document.querySelector(`#${key}`).value = settings[key];
  rebuildLandscape();
  update();
  if (viewMode === 'drone') positionDrone(0);
  if (viewMode === 'firstperson') camera.position.set(0, 1.7, 0);
});
document.querySelector('#capture').addEventListener('click', () => {
  renderer.render(scene, camera);
  const link = document.createElement('a');
  link.download = 'canopy-structure.png';
  link.href = renderer.domElement.toDataURL('image/png');
  link.click();
});
document.querySelector('#save-settings').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'canopy-settings.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
const settingsFile = document.querySelector('#settings-file');
document.querySelector('#load-settings').addEventListener('click', () => settingsFile.click());
settingsFile.addEventListener('change', async () => {
  const file = settingsFile.files[0];
  if (!file) return;
  try {
    const loaded = JSON.parse(await file.text());
    if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) throw new Error('Settings must be a JSON object.');
    const newKeys = ['membraneTension', 'hangerStiffness', 'hangerPretension', 'exaggeration'];
    const oldSimulation = newKeys.every((key) => !(key in loaded));
    if (oldSimulation) for (const key of newKeys) loaded[key] = defaults[key];
    const materialKeys = ['cableMaterial', 'hangerMaterial', 'cableDiameter', 'hangerDiameter'];
    const oldMaterials = materialKeys.every((key) => !(key in loaded));
    if (oldMaterials) {
      loaded.cableMaterial = 'custom';
      loaded.hangerMaterial = 'custom';
      loaded.cableDiameter = defaults.cableDiameter;
      loaded.hangerDiameter = defaults.hangerDiameter;
    }
    const elasticityKeys = ['cableAxialRigidity', 'cableStrength', 'hangerStrength', 'strengthFactor'];
    const oldElasticity = elasticityKeys.every((key) => !(key in loaded));
    if (oldElasticity) {
      loaded.cableAxialRigidity = defaults.cableAxialRigidity;
      loaded.cableStrength = MATERIALS[loaded.cableMaterial]?.strengthMPa ?? defaults.cableStrength;
      loaded.hangerStrength = MATERIALS[loaded.hangerMaterial]?.strengthMPa ?? defaults.hangerStrength;
      loaded.strengthFactor = defaults.strengthFactor;
    }
    const visualKeys = ['flightRadius', 'flightAltitude', 'flightDuration', 'moveSpeed', 'timeOfDay',
      'roofOpacity', 'haze', 'interiorDensity', 'interiorLights'];
    const oldVisuals = visualKeys.every((key) => !(key in loaded));
    if (oldVisuals) for (const key of visualKeys) loaded[key] = defaults[key];
    for (const group of groups) for (const [key, label, min, max, step] of group.controls) {
      const value = loaded[key];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max ||
          Math.abs((value - min) / step - Math.round((value - min) / step)) > 1e-8) {
        throw new Error(`Invalid value for ${label}.`);
      }
    }
    if (!['all', 'neighbors'].includes(loaded.connections) || !['membrane', 'shell'].includes(loaded.domeType) ||
        !['custom', 'steel', 'carbon'].includes(loaded.cableMaterial) || !['custom', 'steel', 'carbon'].includes(loaded.hangerMaterial)) {
      throw new Error('Invalid connection, surface or material type.');
    }
    invalidateSimulation();
    settings = Object.fromEntries(Object.keys(defaults).map((key) => [key, loaded[key]]));
    for (const key of Object.keys(settings)) document.querySelector(`#${key}`).value = settings[key];
    rebuildLandscape();
    update();
    if (viewMode === 'drone') positionDrone(0);
    if (viewMode === 'firstperson') camera.position.set(0, 1.7, 0);
    if (oldSimulation || oldMaterials || oldElasticity || oldVisuals) document.querySelector('#warnings').textContent = 'Legacy settings loaded; new controls use their default values. Run the simulation.';
  } catch (error) {
    const warnings = document.querySelector('#warnings');
    warnings.className = 'warning warning-error';
    warnings.textContent = `Could not load settings: ${error.message}`;
  } finally {
    settingsFile.value = '';
  }
});
function resize() {
  const { clientWidth, clientHeight } = viewport;
  if (!clientWidth || !clientHeight) return;
  camera.aspect = clientWidth / clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(clientWidth, clientHeight);
}
new ResizeObserver(resize).observe(viewport);
update();
resize();
renderer.setAnimationLoop((now) => {
  const delta = lastFrameTime === null ? 0 : Math.min((now - lastFrameTime) / 1000, 0.05);
  lastFrameTime = now;
  if (viewMode === 'orbit') orbit.update();
  if (viewMode === 'firstperson' && model) moveFirstPerson(delta);
  let finished = false;
  if (viewMode === 'drone' && flight) {
    const progress = Math.min(1, (now - flight.start) / flight.duration);
    positionDrone(progress);
    finished = progress >= 1;
  }
  renderer.render(scene, camera);
  if (finished && flight) {
    const wasRecording = flight.recording;
    flight = null;
    document.querySelector('#stop-flight').disabled = true;
    if (wasRecording && recording) {
      recording.completed = true;
      exploreStatus('Finishing the WebM recording…');
      if (recording.recorder.state !== 'inactive') recording.recorder.stop();
    } else {
      exploreStatus('Drone flight complete.');
    }
  }
});
