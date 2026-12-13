import { domeHeight } from './physics.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const subtract = (a, b) => a.map((value, i) => value - b[i]);
const clamp = (value) => Math.max(0, Math.min(1, value));

export function segmentDistanceSquared(p1, q1, p2, q2) {
  const d1 = subtract(q1, p1);
  const d2 = subtract(q2, p2);
  const r = subtract(p1, p2);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  let s = 0;
  let t = 0;
  if (a <= 1e-12 && e <= 1e-12) return dot(r, r);
  if (a <= 1e-12) {
    t = clamp(f / e);
  } else {
    const c = dot(d1, r);
    if (e <= 1e-12) {
      s = clamp(-c / a);
    } else {
      const b = dot(d1, d2);
      const denominator = a * e - b * b;
      if (denominator > 1e-12) s = clamp((b * f - c * e) / denominator);
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a); }
      else if (t > 1) { t = 1; s = clamp((b - c) / a); }
    }
  }
  const delta = r.map((value, i) => value + d1[i] * s - d2[i] * t);
  return dot(delta, delta);
}

export function flightPoint(settings, progress) {
  const angle = 2 * Math.PI * progress;
  const radius = settings.domeRadius * settings.flightRadius / 100;
  return [radius * Math.cos(angle), settings.flightAltitude, radius * Math.sin(angle)];
}

export function roofHeightAt(settings, simulation, x, z) {
  if (!simulation) return domeHeight(x, z, settings.domeRadius, settings.domeHeight);
  const vertices = simulation.roofVertices;
  for (const [ia, ib, ic] of simulation.roofTriangles) {
    const a = vertices[ia];
    const b = vertices[ib];
    const c = vertices[ic];
    const determinant = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
    const v = ((x - a[0]) * (c[2] - a[2]) - (z - a[2]) * (c[0] - a[0])) / determinant;
    const w = ((b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])) / determinant;
    const u = 1 - v - w;
    if (u >= -1e-9 && v >= -1e-9 && w >= -1e-9) return u * a[1] + v * b[1] + w * c[1];
  }
  return null;
}

export function flightObstacles(settings, model, simulation, landscape) {
  const obstacles = landscape.map((obstacle) => ({
    start: [obstacle.x, 0, obstacle.z], end: [obstacle.x, obstacle.height, obstacle.z],
    radius: obstacle.radius, label: 'interior object'
  }));
  for (const pole of model.poles) {
    obstacles.push({ start: [pole.x, 0, pole.y], end: [pole.x, settings.poleHeight, pole.y], radius: 13, label: 'pole' });
  }
  for (const [ropeIndex, rope] of model.ropes.entries()) {
    for (const [spanIndex, span] of rope.spans.entries()) {
      const simulated = simulation?.ropeResults[ropeIndex][spanIndex];
      const heights = simulated ? simulated.heights : span.heights;
      const hangers = simulated ? simulated.hangers : span.hangers;
      for (let i = 1; i < span.points.length; i++) {
        obstacles.push({
          start: [span.points[i - 1].x, heights[i - 1], span.points[i - 1].y],
          end: [span.points[i].x, heights[i], span.points[i].y], radius: 0, label: 'cable'
        });
      }
      for (const hanger of hangers) {
        const point = span.points[hanger.index];
        obstacles.push({ start: [point.x, heights[hanger.index], point.y], end: [point.x, hanger.roof, point.y], radius: 0, label: 'hanger' });
      }
    }
  }
  return obstacles;
}

export function validateFlight(settings, simulation, obstacles, clearance = 3) {
  const radius = settings.domeRadius * settings.flightRadius / 100;
  if (!(radius > 0) || !(settings.flightAltitude > clearance)) return 'Flight altitude must be above the ground clearance.';
  const count = Math.max(240, Math.ceil(2 * Math.PI * radius / 10));
  let previous = flightPoint(settings, 0);
  for (let i = 0; i <= count; i++) {
    const point = flightPoint(settings, i / count);
    const roof = roofHeightAt(settings, simulation, point[0], point[2]);
    if (roof === null || point[1] + clearance >= roof) return 'Flight path is too close to or above the dome. Lower its altitude or radius.';
    if (i > 0) {
      for (const obstacle of obstacles) {
        const margin = clearance + obstacle.radius;
        if (Math.max(previous[0], point[0]) + margin < Math.min(obstacle.start[0], obstacle.end[0]) ||
            Math.min(previous[0], point[0]) - margin > Math.max(obstacle.start[0], obstacle.end[0]) ||
            Math.max(previous[1], point[1]) + margin < Math.min(obstacle.start[1], obstacle.end[1]) ||
            Math.min(previous[1], point[1]) - margin > Math.max(obstacle.start[1], obstacle.end[1]) ||
            Math.max(previous[2], point[2]) + margin < Math.min(obstacle.start[2], obstacle.end[2]) ||
            Math.min(previous[2], point[2]) - margin > Math.max(obstacle.start[2], obstacle.end[2])) continue;
        if (segmentDistanceSquared(previous, point, obstacle.start, obstacle.end) < margin ** 2) {
          return `Flight path is too close to a ${obstacle.label}. Change the radius or altitude.`;
        }
      }
    }
    previous = point;
  }
  return null;
}
