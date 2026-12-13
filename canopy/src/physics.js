import { cableSelfWeight } from './materials.js';

// The cable equation is H z'' = downward load, with fixed horizontal coordinates.
export function solveSpan(length, startHeight, endHeight, horizontalTension, cableLoad, pointLoads) {
  if (!(length > 0) || !(horizontalTension > 0) || cableLoad < 0) {
    throw new Error('Span length and horizontal tension must be positive; cable load cannot be negative.');
  }
  const count = pointLoads.length;
  if (count < 2 || pointLoads.some((load) => !Number.isFinite(load) || load < 0)) {
    throw new Error('A span needs at least two nodes and non-negative finite loads.');
  }
  const dx = length / (count - 1);
  const z = new Array(count);
  z[0] = startHeight;
  z[count - 1] = endHeight;
  if (count === 2) return z;

  const n = count - 2;
  const c = new Array(n);
  const d = new Array(n);
  for (let i = 0; i < n; i++) {
    const node = i + 1;
    const rhs = (pointLoads[node] + cableLoad * dx) * dx / horizontalTension;
    const b = -2 - (i > 0 ? c[i - 1] : 0);
    c[i] = i < n - 1 ? 1 / b : 0;
    let value = rhs;
    if (i === 0) value -= startHeight;
    if (i === n - 1) value -= endHeight;
    d[i] = (value - (i > 0 ? d[i - 1] : 0)) / b;
  }
  for (let i = n - 1; i >= 0; i--) {
    z[i + 1] = d[i] - (i < n - 1 ? c[i] * z[i + 2] : 0);
  }
  return z;
}

export function domeHeight(x, y, radius, height) {
  const ratio = (x * x + y * y) / (radius * radius);
  return ratio <= 1 ? height * Math.sqrt(Math.max(0, 1 - ratio)) : null;
}

function anchorAlong(p, direction, radius) {
  const dot = p.x * direction.x + p.y * direction.y;
  const discriminant = dot * dot + radius * radius - p.x * p.x - p.y * p.y;
  if (discriminant <= 0) throw new Error('Anchor radius must exceed the pole circle radius.');
  const distance = -dot + Math.sqrt(discriminant);
  return { x: p.x + distance * direction.x, y: p.y + distance * direction.y };
}

function createSpan(start, end, startHeight, endHeight, settings) {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const intervals = Math.max(2, Math.ceil(length / settings.spacing));
  const points = Array.from({ length: intervals + 1 }, (_, i) => ({
    x: start.x + (end.x - start.x) * i / intervals,
    y: start.y + (end.y - start.y) * i / intervals
  }));
  const unloaded = solveSpan(length, startHeight, endHeight, settings.tension, settings.cableLoad, points.map(() => 0));
  const candidates = [];
  for (let i = 1; i < intervals; i++) {
    const roof = domeHeight(points[i].x, points[i].y, settings.domeRadius, settings.domeHeight);
    if (roof !== null && unloaded[i] > roof + 1) candidates.push({ index: i, roof });
  }
  return { length, points, startHeight, endHeight, unloaded, candidates };
}

export function calculateStructure(settings) {
  settings = { ...settings, cableLoad: cableSelfWeight(settings) };
  const values = ['poleRadius', 'poleHeight', 'domeRadius', 'domeHeight', 'anchorRadius', 'spacing', 'tension', 'cableLoad', 'roofLoad'];
  if (values.some((key) => !Number.isFinite(settings[key])) || !Number.isInteger(settings.poles) ||
      settings.poles < 3 || settings.poleRadius <= 0 || settings.poleHeight <= 0 ||
      settings.domeRadius <= 0 || settings.domeHeight <= 0 ||
      settings.anchorRadius <= Math.max(settings.poleRadius, settings.domeRadius) ||
      settings.spacing <= 0 || settings.tension <= 0 || settings.cableLoad < 0 || settings.roofLoad < 0) {
    throw new Error('Invalid dimensions or loads: anchors must be outside both the pole circle and dome.');
  }
  const poles = Array.from({ length: settings.poles }, (_, i) => {
    const angle = 2 * Math.PI * i / settings.poles;
    return { x: settings.poleRadius * Math.cos(angle), y: settings.poleRadius * Math.sin(angle) };
  });
  const ropes = [];
  for (let a = 0; a < poles.length; a++) {
    for (let b = a + 1; b < poles.length; b++) {
      if (settings.connections === 'neighbors' && b !== a + 1 && !(a === 0 && b === poles.length - 1)) continue;
      const p = poles[a];
      const q = poles[b];
      const length = Math.hypot(q.x - p.x, q.y - p.y);
      const direction = { x: (q.x - p.x) / length, y: (q.y - p.y) / length };
      const start = anchorAlong(p, { x: -direction.x, y: -direction.y }, settings.anchorRadius);
      const end = anchorAlong(q, direction, settings.anchorRadius);
      ropes.push({
        poles: [a, b],
        anchors: [start, end],
        spans: [
          createSpan(start, p, 0, settings.poleHeight, settings),
          createSpan(p, q, settings.poleHeight, settings.poleHeight, settings),
          createSpan(q, end, settings.poleHeight, 0, settings)
        ]
      });
    }
  }
  const hangerCount = ropes.reduce((sum, rope) => sum + rope.spans.reduce((s, span) => s + span.candidates.length, 0), 0);
  const totalRoofLoad = Math.PI * settings.domeRadius ** 2 * settings.roofLoad;
  const loadPerHanger = hangerCount ? totalRoofLoad / hangerCount : 0;
  let maxTension = 0;
  let maxSag = 0;
  let invalidHangers = 0;
  let belowGround = 0;
  let roofCrossings = 0;
  for (const rope of ropes) {
    for (const span of rope.spans) {
      const loads = span.points.map(() => 0);
      for (const hanger of span.candidates) loads[hanger.index] = loadPerHanger;
      span.heights = solveSpan(span.length, span.startHeight, span.endHeight, settings.tension, settings.cableLoad, loads);
      span.hangers = span.candidates.map((hanger) => {
        const height = span.heights[hanger.index];
        const valid = height > hanger.roof;
        if (!valid) invalidHangers++;
        return { ...hanger, valid };
      });
      const dx = span.length / (span.points.length - 1);
      for (let i = 0; i < span.points.length; i++) {
        const straight = span.startHeight + (span.endHeight - span.startHeight) * i / (span.points.length - 1);
        maxSag = Math.max(maxSag, straight - span.heights[i]);
        if (span.heights[i] < -0.01) belowGround++;
        const roof = domeHeight(span.points[i].x, span.points[i].y, settings.domeRadius, settings.domeHeight);
        if (roof !== null && span.heights[i] < roof - 0.01) roofCrossings++;
        if (i > 0) {
          const slope = (span.heights[i] - span.heights[i - 1]) / dx;
          maxTension = Math.max(maxTension, settings.tension * Math.hypot(1, slope));
        }
      }
    }
  }
  return { poles, ropes, hangerCount, loadPerHanger, totalRoofLoad, maxTension, maxSag, invalidHangers, belowGround, roofCrossings };
}
