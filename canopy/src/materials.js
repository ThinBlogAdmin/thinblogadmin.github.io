// Illustrative effective properties, not manufacturer-specific design values.
export const MATERIALS = {
  steel: { density: 7850, modulusGPa: 160, strengthMPa: 1570 },
  carbon: { density: 1600, modulusGPa: 150, strengthMPa: 1400 }
};

const gravity = 9.80665;

export function effectiveArea(diameterMm) {
  if (!Number.isFinite(diameterMm) || diameterMm <= 0) throw new Error('Effective diameter must be positive.');
  return Math.PI * (diameterMm / 1000) ** 2 / 4;
}

function materialFor(name) {
  if (!Object.prototype.hasOwnProperty.call(MATERIALS, name)) throw new Error('Unknown cable or hanger material.');
  return MATERIALS[name];
}

export function cableSelfWeight(settings) {
  const material = settings.cableMaterial ?? 'custom';
  if (material === 'custom') {
    if (!Number.isFinite(settings.cableLoad) || settings.cableLoad < 0) throw new Error('Cable self-weight must be non-negative.');
    return settings.cableLoad;
  }
  return materialFor(material).density * effectiveArea(settings.cableDiameter) * gravity / 1000;
}

export function cableAxialRigidity(settings) {
  const material = settings.cableMaterial ?? 'custom';
  if (material === 'custom') {
    if (!Number.isFinite(settings.cableAxialRigidity) || settings.cableAxialRigidity <= 0) {
      throw new Error('Cable axial rigidity must be positive.');
    }
    return settings.cableAxialRigidity;
  }
  return materialFor(material).modulusGPa * 1e6 * effectiveArea(settings.cableDiameter);
}

export function checkStrength(force, diameterMm, strengthMPa, factor) {
  if (!Number.isFinite(force) || force < 0 || !Number.isFinite(strengthMPa) || strengthMPa <= 0 ||
      !Number.isFinite(factor) || factor < 1) {
    throw new Error('Strength check needs non-negative force, positive strength and a safety factor of at least one.');
  }
  const area = effectiveArea(diameterMm);
  const stressMPa = force / area / 1000;
  const allowableMPa = strengthMPa / factor;
  return { stressMPa, allowableMPa, utilization: stressMPa / allowableMPa, exceeds: stressMPa > allowableMPa };
}

export function validateHangerMaterial(settings) {
  const material = settings.hangerMaterial ?? 'custom';
  if (material === 'custom') {
    if (!Number.isFinite(settings.hangerStiffness) || settings.hangerStiffness <= 0) {
      throw new Error('Hanger stiffness must be positive.');
    }
  } else {
    materialFor(material);
    effectiveArea(settings.hangerDiameter);
  }
}

export function hangerProperties(settings, length) {
  validateHangerMaterial(settings);
  if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(settings.hangerPretension) || settings.hangerPretension < 0) {
    throw new Error('Hanger length must be positive and pretension cannot be negative.');
  }
  const material = settings.hangerMaterial ?? 'custom';
  if (material === 'custom') {
    const restLength = length - settings.hangerPretension / settings.hangerStiffness;
    if (restLength <= 0) throw new Error('Hanger pretension and stiffness imply a non-positive unstretched length.');
    return { stiffness: settings.hangerStiffness, weight: 0 };
  }
  const properties = materialFor(material);
  const area = effectiveArea(settings.hangerDiameter);
  const axialRigidity = properties.modulusGPa * 1e6 * area;
  const restLength = length / (1 + settings.hangerPretension / axialRigidity);
  return {
    stiffness: axialRigidity / restLength,
    weight: properties.density * area * restLength * gravity / 1000
  };
}
