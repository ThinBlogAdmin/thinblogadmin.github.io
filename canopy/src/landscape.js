import * as THREE from 'three';

function randomGenerator() {
  let state = 126381;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function disposeGroup(group) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  group.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (Array.isArray(object.material)) object.material.forEach((material) => materials.add(material));
    else if (object.material) materials.add(object.material);
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => {
    if (material.map) textures.add(material.map);
    material.dispose();
  });
  textures.forEach((texture) => texture.dispose());
  group.clear();
}

export function createLandscape(settings) {
  const group = new THREE.Group();
  const obstacles = [];
  const lights = [];
  const random = randomGenerator();
  const radius = settings.domeRadius;
  const flightRadius = radius * settings.flightRadius / 100;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the landscape texture.');
  context.fillStyle = '#b3c5a5';
  context.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3000; i++) {
    context.fillStyle = i % 2 ? '#829d7830' : '#e5dec130';
    context.fillRect(random() * 256, random() * 256, 1 + random() * 4, 1 + random() * 3);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(radius / 50, radius / 50);
  const lawn = new THREE.Mesh(new THREE.CircleGeometry(radius, 128), new THREE.MeshStandardMaterial({ map: texture, roughness: 1 }));
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.y = -0.02;
  lawn.receiveShadow = true;
  group.add(lawn);
  const pathMaterial = new THREE.MeshStandardMaterial({ color: '#ddd7c3', roughness: 1 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.72, radius * 0.72 + 9, 128), pathMaterial);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  group.add(ring);
  for (let i = 0; i < 4; i++) {
    const path = new THREE.Mesh(new THREE.PlaneGeometry(7, radius * 1.44), pathMaterial);
    path.rotation.x = -Math.PI / 2;
    path.rotation.z = Math.PI * i / 4;
    path.position.y = 0.04;
    group.add(path);
  }
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(Math.min(28, radius * 0.04), 32), pathMaterial);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.05;
  group.add(plaza);

  function location(size, near = false) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const radial = near ? Math.min(radius * 0.4, 40 + random() * 140) : radius * (0.035 + 0.88 * Math.sqrt(random()));
      const angle = random() * Math.PI * 2;
      if (Math.abs(radial - flightRadius) < size + 22 || radial < size + 24) continue;
      const x = radial * Math.cos(angle);
      const z = radial * Math.sin(angle);
      if (obstacles.some((other) => Math.hypot(x - other.x, z - other.z) < size + other.radius + 3)) continue;
      return { x, z };
    }
    return null;
  }
  const treeCount = Math.round(settings.interiorDensity * 3);
  if (treeCount) {
    const trunkGeometry = new THREE.CylinderGeometry(0.7, 1, 1, 6);
    const crownGeometry = new THREE.IcosahedronGeometry(1, 1);
    const trunks = new THREE.InstancedMesh(trunkGeometry, new THREE.MeshStandardMaterial({ color: '#776c50' }), treeCount);
    const crowns = new THREE.InstancedMesh(crownGeometry, new THREE.MeshStandardMaterial({ color: '#698f6b', roughness: 1 }), treeCount);
    const dummy = new THREE.Object3D();
    let count = 0;
    for (let i = 0; i < treeCount; i++) {
      const position = location(8, i < 15);
      if (!position) continue;
      const height = 8 + random() * 9;
      const spread = 3 + random() * 3;
      dummy.position.set(position.x, height * 0.3, position.z);
      dummy.scale.set(0.6, height * 0.6, 0.6);
      dummy.updateMatrix();
      trunks.setMatrixAt(count, dummy.matrix);
      dummy.position.set(position.x, height * 0.72, position.z);
      dummy.scale.set(spread, height * 0.35, spread);
      dummy.updateMatrix();
      crowns.setMatrixAt(count, dummy.matrix);
      obstacles.push({ x: position.x, z: position.z, height: height * 1.1, radius: spread });
      count++;
    }
    trunks.count = count;
    crowns.count = count;
    trunks.castShadow = true;
    crowns.castShadow = true;
    group.add(trunks, crowns);
  }

  const buildingMaterial = new THREE.MeshStandardMaterial({ color: '#ded8c4', roughness: 0.8 });
  const roofMaterial = new THREE.MeshStandardMaterial({ color: '#74887a', roughness: 0.8 });
  const buildingCount = Math.round(settings.interiorDensity / 6);
  for (let i = 0; i < buildingCount; i++) {
    const width = 16 + random() * 16;
    const depth = 14 + random() * 14;
    const height = 7 + random() * 12;
    const footprint = Math.hypot(width, depth) / 2;
    const position = location(footprint, i < 3);
    if (!position) continue;
    const building = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), buildingMaterial);
    building.position.set(position.x, height / 2, position.z);
    building.castShadow = true;
    building.receiveShadow = true;
    group.add(building);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 2, 1, depth + 2), roofMaterial);
    roof.position.set(position.x, height + 0.5, position.z);
    roof.castShadow = true;
    group.add(roof);
    obstacles.push({ x: position.x, z: position.z, height: height + 1, radius: footprint + 1 });
  }

  const figureGeometry = new THREE.CylinderGeometry(0.25, 0.3, 1.2, 6);
  const headGeometry = new THREE.SphereGeometry(0.23, 8, 6);
  const figureMaterial = new THREE.MeshStandardMaterial({ color: '#45697d' });
  for (let i = 0; i < 8 && settings.interiorDensity > 0; i++) {
    const angle = i * Math.PI / 4;
    const distance = 12 + i * 4;
    const body = new THREE.Mesh(figureGeometry, figureMaterial);
    body.position.set(Math.cos(angle) * distance, 0.75, Math.sin(angle) * distance);
    const head = new THREE.Mesh(headGeometry, figureMaterial);
    head.position.set(body.position.x, 1.55, body.position.z);
    group.add(body, head);
  }
  const lampMaterial = new THREE.MeshStandardMaterial({ color: '#e5c998', emissive: '#d99f55', emissiveIntensity: 0.7 });
  const poleMaterial = new THREE.MeshStandardMaterial({ color: '#647a6d' });
  for (let i = 0; i < 6; i++) {
    const angle = i * Math.PI / 3;
    const distance = Math.min(80, radius * 0.12);
    const x = Math.cos(angle) * distance;
    const z = Math.sin(angle) * distance;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 8, 6), poleMaterial);
    pole.position.set(x, 4, z);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), lampMaterial);
    lamp.position.set(x, 8, z);
    const light = new THREE.PointLight('#ffe3b5', 0, 250, 2);
    light.position.set(x, 8, z);
    group.add(pole, lamp, light);
    lights.push(light);
    obstacles.push({ x, z, height: 9, radius: 1 });
  }
  return { group, obstacles, lights };
}
