import { calculateStructure } from './physics.js';
import { cableAxialRigidity, hangerProperties, validateHangerMaterial } from './materials.js';

function cableResponse(cable, movement) {
  const dz = cable.referenceDz + movement;
  const length = Math.hypot(cable.dx, dz);
  const extension = Math.max(0, length - cable.restLength);
  const force = cable.rigidity * extension / cable.restLength;
  const vertical = force * dz / length;
  const tangent = extension > 0
    ? cable.rigidity / cable.restLength * (dz / length) ** 2 + force * cable.dx ** 2 / length ** 3
    : 0;
  return { force, vertical, tangent, length, extension };
}

// Minimizes vertical-displacement energy with tension-only cables and hangers.
export function solveEquilibrium(size, linearElements, hangers, loads, options = {}) {
  const maxNewton = options.maxNewton ?? 80;
  const maxCG = options.maxCG ?? 2000;
  const tolerance = options.tolerance ?? 1e-5;
  const cables = options.cables ?? [];
  const initial = options.initial ?? new Float64Array(size);
  const u = Float64Array.from(initial);
  const scale = Math.max(1, ...loads.map(Math.abs), ...hangers.map((h) => h.pretension));
  const elementValue = (element, vector) => element.terms.reduce((sum, term) => sum + term.weight * vector[term.index], 0);

  function evaluate(vector) {
    let energy = 0;
    const gradient = new Float64Array(size);
    for (let i = 0; i < size; i++) {
      energy -= loads[i] * vector[i];
      gradient[i] = -loads[i];
    }
    for (const element of linearElements) {
      const value = elementValue(element, vector);
      energy += 0.5 * element.stiffness * value * value;
      for (const term of element.terms) gradient[term.index] += element.stiffness * value * term.weight;
    }
    for (const cable of cables) {
      const movement = elementValue(cable, vector);
      const response = cableResponse(cable, movement);
      const reference = cableResponse(cable, 0);
      energy += 0.5 * cable.rigidity / cable.restLength *
        (response.extension ** 2 - reference.extension ** 2) - reference.vertical * movement;
      for (const term of cable.terms) gradient[term.index] += (response.vertical - reference.vertical) * term.weight;
    }
    for (const hanger of hangers) {
      const extension = elementValue(hanger, vector) + hanger.pretension / hanger.stiffness;
      if (extension <= 0) continue;
      const force = hanger.stiffness * extension;
      energy += 0.5 * hanger.stiffness * extension * extension;
      for (const term of hanger.terms) gradient[term.index] += force * term.weight;
    }
    return { energy, gradient };
  }

  function solveDirection(gradient) {
    const active = hangers.filter((hanger) =>
      elementValue(hanger, u) + hanger.pretension / hanger.stiffness > 0);
    const cableTangents = cables.map((cable) => ({
      terms: cable.terms, stiffness: cableResponse(cable, elementValue(cable, u)).tangent
    }));
    const elements = [...linearElements, ...active, ...cableTangents];
    const diagonal = new Float64Array(size);
    for (const element of elements) {
      for (const term of element.terms) diagonal[term.index] += element.stiffness * term.weight ** 2;
    }
    if (diagonal.some((value) => !(value > 0) || !Number.isFinite(value))) {
      throw new Error('The stiffness matrix is singular or invalid.');
    }
    const multiply = (vector) => {
      const result = new Float64Array(size);
      for (const element of elements) {
        const force = element.stiffness * elementValue(element, vector);
        for (const term of element.terms) result[term.index] += force * term.weight;
      }
      return result;
    };
    const direction = new Float64Array(size);
    const residual = Float64Array.from(gradient, (value) => -value);
    const z = Float64Array.from(residual, (value, i) => value / diagonal[i]);
    const p = Float64Array.from(z);
    let rz = residual.reduce((sum, value, i) => sum + value * z[i], 0);
    const target = Math.max(1e-12, Math.sqrt(residual.reduce((sum, value) => sum + value * value, 0)) * 1e-8);
    let converged = Math.sqrt(residual.reduce((sum, value) => sum + value * value, 0)) <= target;
    for (let iteration = 0; iteration < maxCG && !converged; iteration++) {
      const ap = multiply(p);
      const denominator = p.reduce((sum, value, i) => sum + value * ap[i], 0);
      if (!(denominator > 0) || !Number.isFinite(denominator)) break;
      const alpha = rz / denominator;
      let norm = 0;
      for (let i = 0; i < size; i++) {
        direction[i] += alpha * p[i];
        residual[i] -= alpha * ap[i];
        norm += residual[i] * residual[i];
      }
      if (Math.sqrt(norm) <= target) {
        converged = true;
        break;
      }
      for (let i = 0; i < size; i++) z[i] = residual[i] / diagonal[i];
      const next = residual.reduce((sum, value, i) => sum + value * z[i], 0);
      const beta = next / rz;
      for (let i = 0; i < size; i++) p[i] = z[i] + beta * p[i];
      rz = next;
    }
    return { direction, converged };
  }

  let state = evaluate(u);
  let iteration = 0;
  let reason = 'Iteration limit reached.';
  let relativeResidual = Math.max(0, ...state.gradient.map(Math.abs)) / scale;
  while (relativeResidual > tolerance && iteration < maxNewton) {
    const step = solveDirection(state.gradient);
    if (!step.converged) { reason = 'The linear solver did not converge.'; break; }
    const directionalDerivative = state.gradient.reduce((sum, value, i) => sum + value * step.direction[i], 0);
    if (!(directionalDerivative < 0)) { reason = 'Could not find a descent direction.'; break; }
    let alpha = 1;
    let accepted = false;
    while (alpha >= 1 / 1048576) {
      const trial = Float64Array.from(u, (value, i) => value + alpha * step.direction[i]);
      const next = evaluate(trial);
      if (next.energy <= state.energy + 1e-4 * alpha * directionalDerivative) {
        u.set(trial);
        state = next;
        accepted = true;
        break;
      }
      alpha /= 2;
    }
    if (!accepted) { reason = 'The equilibrium line search did not converge.'; break; }
    iteration++;
    relativeResidual = Math.max(0, ...state.gradient.map(Math.abs)) / scale;
  }
  const converged = Number.isFinite(relativeResidual) && relativeResidual <= tolerance;
  return { displacement: Array.from(u), converged, relativeResidual, iterations: iteration, reason: converged ? '' : reason };
}

function makeRoof(settings) {
  const rings = 12;
  const sectors = 48;
  const nodes = [{ x: 0, y: 0, z: settings.domeHeight, fixed: false }];
  for (let ring = 1; ring <= rings; ring++) {
    const radius = settings.domeRadius * ring / rings;
    const z = settings.domeHeight * Math.sqrt(1 - (ring / rings) ** 2);
    for (let sector = 0; sector < sectors; sector++) {
      const angle = 2 * Math.PI * sector / sectors;
      nodes.push({ x: radius * Math.cos(angle), y: radius * Math.sin(angle), z, fixed: ring === rings });
    }
  }
  const index = (ring, sector) => 1 + (ring - 1) * sectors + (sector % sectors);
  const triangles = [];
  for (let sector = 0; sector < sectors; sector++) triangles.push([0, index(1, sector), index(1, sector + 1)]);
  for (let ring = 1; ring < rings; ring++) {
    for (let sector = 0; sector < sectors; sector++) {
      const a = index(ring, sector);
      const b = index(ring, sector + 1);
      const c = index(ring + 1, sector);
      const d = index(ring + 1, sector + 1);
      triangles.push([a, c, d], [a, d, b]);
    }
  }
  return { nodes, triangles };
}

function triangleData(nodes, indices) {
  const [a, b, c] = indices.map((i) => nodes[i]);
  const determinant = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
  const area = Math.abs(determinant) / 2;
  const gradients = [
    [(b.y - c.y) / determinant, (c.x - b.x) / determinant],
    [(c.y - a.y) / determinant, (a.x - c.x) / determinant],
    [(a.y - b.y) / determinant, (b.x - a.x) / determinant]
  ];
  return { a, b, c, determinant, area, gradients };
}

function roofPoint(roof, x, y) {
  for (const triangle of roof.data) {
    const { a, b, c, determinant } = triangle;
    const v = ((x - a.x) * (c.y - a.y) - (y - a.y) * (c.x - a.x)) / determinant;
    const w = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / determinant;
    const u = 1 - v - w;
    if (u >= -1e-9 && v >= -1e-9 && w >= -1e-9) {
      return { indices: triangle.indices, weights: [u, v, w], z: u * a.z + v * b.z + w * c.z };
    }
  }
  return null;
}

export function simulateStructure(settings, options = {}) {
  if (!(settings.membraneTension > 0) || settings.hangerPretension < 0 ||
      ![settings.membraneTension, settings.hangerPretension].every(Number.isFinite)) {
    throw new Error('Membrane tension must be positive; hanger pretension cannot be negative.');
  }
  validateHangerMaterial(settings);
  if (!['membrane', 'shell'].includes(settings.domeType)) throw new Error('Unknown dome type.');
  const structure = calculateStructure(settings);
  const rigidity = cableAxialRigidity(settings);
  const roof = makeRoof(settings);
  roof.data = roof.triangles.map((indices) => ({ indices, ...triangleData(roof.nodes, indices) }));
  const linear = [];
  const cables = [];
  const hangers = [];
  const loads = [];
  const addDof = () => { loads.push(0); return loads.length - 1; };
  for (const node of roof.nodes) node.dof = node.fixed || settings.domeType === 'shell' ? -1 : addDof();
  for (const triangle of roof.data) {
    const terms = [[], []];
    for (let i = 0; i < 3; i++) {
      const node = roof.nodes[triangle.indices[i]];
      if (node.dof >= 0) {
        loads[node.dof] -= settings.roofLoad * triangle.area / 3;
        terms[0].push({ index: node.dof, weight: triangle.gradients[i][0] });
        terms[1].push({ index: node.dof, weight: triangle.gradients[i][1] });
      }
    }
    for (const component of terms) if (component.length) linear.push({ stiffness: settings.membraneTension * triangle.area, terms: component });
  }
  const spans = [];
  for (const rope of structure.ropes) {
    const resultSpans = [];
    for (const span of rope.spans) {
      const dx = span.length / (span.points.length - 1);
      const dofs = span.points.map((_, i) => i === 0 || i === span.points.length - 1 ? -1 : addDof());
      const spanCables = [];
      for (let i = 1; i < dofs.length; i++) {
        const terms = [];
        if (dofs[i - 1] >= 0) terms.push({ index: dofs[i - 1], weight: -1 });
        if (dofs[i] >= 0) terms.push({ index: dofs[i], weight: 1 });
        const referenceDz = span.unloaded[i] - span.unloaded[i - 1];
        const length = Math.hypot(dx, referenceDz);
        const referenceForce = settings.tension * length / dx;
        const restLength = length / (1 + referenceForce / rigidity);
        const cable = { terms, dx, referenceDz, restLength, rigidity };
        spanCables.push(cable);
        if (terms.length) cables.push(cable);
      }
      const spanHangers = [];
      for (const candidate of span.candidates) {
        const i = candidate.index;
        const point = span.points[i];
        const attachment = roofPoint(roof, point.x, point.y);
        if (!attachment || span.unloaded[i] <= attachment.z + 1) continue;
        const gap = span.unloaded[i] - attachment.z;
        const { stiffness, weight } = hangerProperties(settings, gap);
        const terms = [{ index: dofs[i], weight: 1 }];
        loads[dofs[i]] -= weight / 2;
        for (let j = 0; j < 3; j++) {
          const node = roof.nodes[attachment.indices[j]];
          if (node.dof >= 0) {
            terms.push({ index: node.dof, weight: -attachment.weights[j] });
            loads[node.dof] -= weight * attachment.weights[j] / 2;
          }
        }
        const hanger = { terms, stiffness, pretension: settings.hangerPretension, index: i, attachment, gap };
        hangers.push(hanger);
        spanHangers.push(hanger);
      }
      resultSpans.push({ span, dofs, cables: spanCables, hangers: spanHangers });
    }
    spans.push(resultSpans);
  }
  const solution = solveEquilibrium(loads.length, linear, hangers, loads, { ...options, cables });
  const displacement = (dof) => dof < 0 ? 0 : solution.displacement[dof];
  const roofVertices = roof.nodes.map((node) => [node.x, node.z + displacement(node.dof), node.y]);
  const maxRoofDisplacement = Math.max(0, ...roof.nodes.map((node) => Math.abs(displacement(node.dof))));
  const roofBelowGround = roofVertices.filter((vertex) => vertex[1] < -0.01).length;
  let maxTension = 0;
  let maxHangerForce = 0;
  let slackCableSegments = 0;
  let slackHangers = 0;
  let intersections = 0;
  let belowGround = 0;
  const ropeResults = spans.map((rope) => rope.map(({ span, dofs, cables: spanCables, hangers: spanHangers }) => {
    const heights = span.unloaded.map((height, i) => height + displacement(dofs[i]));
    for (let i = 0; i < heights.length; i++) {
      if (heights[i] < -0.01) belowGround++;
      const roofAttachment = roofPoint(roof, span.points[i].x, span.points[i].y);
      if (roofAttachment) {
        const roofZ = roofAttachment.z + roofAttachment.indices.reduce((sum, index, j) => sum + roofAttachment.weights[j] * displacement(roof.nodes[index].dof), 0);
        if (heights[i] < roofZ - 0.01) intersections++;
      }
      if (i > 0) {
        const cable = spanCables[i - 1];
        const response = cableResponse(cable, displacement(dofs[i]) - displacement(dofs[i - 1]));
        maxTension = Math.max(maxTension, response.force);
        if (response.force <= 1e-8) slackCableSegments++;
      }
    }
    const resultHangers = spanHangers.map((hanger) => {
      const delta = hanger.terms.reduce((sum, term) => sum + term.weight * solution.displacement[term.index], 0);
      const force = Math.max(0, hanger.pretension + hanger.stiffness * delta);
      maxHangerForce = Math.max(maxHangerForce, force);
      if (force <= 1e-8) slackHangers++;
      const roofZ = hanger.attachment.z + hanger.attachment.indices.reduce((sum, index, j) => sum + hanger.attachment.weights[j] * displacement(roof.nodes[index].dof), 0);
      return { index: hanger.index, roof: roofZ, referenceRoof: hanger.attachment.z, valid: force > 1e-8, force };
    });
    return { heights, hangers: resultHangers };
  }));
  return {
    ...solution, displacement: undefined, roofVertices,
    roofReference: roof.nodes.map((node) => [node.x, node.z, node.y]), roofTriangles: roof.triangles,
    ropeResults, hangerCount: hangers.length, maxRoofDisplacement, maxTension, maxHangerForce,
    slackHangers, slackCableSegments, intersections, belowGround, roofBelowGround,
    projectedArea: roof.data.reduce((sum, triangle) => sum + triangle.area, 0)
  };
}
