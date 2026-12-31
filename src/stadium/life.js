/**
 * Matchday flags for Jawaharlal Nehru International Stadium,
 * Kaloor, Kochi (JLN Stadium — home of Kerala Blasters FC / "Manjappada").
 *
 * Manjappada supporter flags flutter along the tier rails.
 */
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Shared GPU wave shader hook for InstancedMesh (zero CPU cost per frame!)
// ---------------------------------------------------------------------------
function attachWaveShader(material, timeUniform) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec3 fPos = vec3(0.0);
         #ifdef USE_INSTANCING
           fPos = instanceMatrix[3].xyz;
         #endif
         float phase = fPos.x * 0.17 + fPos.z * 0.13;
         float clothT = clamp(transformed.x / 2.8, 0.0, 1.0);
         transformed.z += sin(uTime * 6.5 - clothT * 5.0 + phase) * 0.28 * clothT;
         transformed.y += cos(uTime * 4.2 - clothT * 3.5 + phase) * 0.09 * clothT;`,
      );
  };
  material.customProgramCacheKey = () => 'jln-flag-wave';
  return material;
}

// ---------------------------------------------------------------------------
// Main builder
// ---------------------------------------------------------------------------
export function buildStadiumLife({ group }) {
  const lifeGroup = new THREE.Group();
  lifeGroup.name = 'stadium-life';
  group.add(lifeGroup);

  const uTime = { value: 0 };
  const colorTmp = new THREE.Color();

  // -------------------------------------------------------------------------
  // Fluttering Supporter Flags along Lower & Upper Tier Rails
  // -------------------------------------------------------------------------
  const poleGeo = new THREE.CylinderGeometry(0.05, 0.06, 4.4, 5);
  poleGeo.translate(0, 2.2, 0);
  const clothGeo = new THREE.PlaneGeometry(2.8, 1.45, 6, 1);
  clothGeo.translate(1.4, 3.65, 0); // anchored at pole edge u=0

  const poleMat = new THREE.MeshStandardMaterial({ color: 0xdce2e8, roughness: 0.4, metalness: 0.6 });
  const clothMat = attachWaveShader(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.68,
      side: THREE.DoubleSide,
    }),
    uTime,
  );

  const flagEntries = [];
  const flagRings = [
    { rx: 56.8, rz: 76.8, y: 1.5, count: 24 },
    { rx: 92.8, rz: 111.8, y: 23.0, count: 28 },
  ];
  for (const ring of flagRings) {
    for (let i = 0; i < ring.count; i++) {
      const ang = (i / ring.count) * Math.PI * 2;
      const lx = ring.rx * Math.cos(ang);
      const lz = ring.rz * Math.sin(ang);
      // Skip north tunnel opening
      if (ring.y < 5 && lz < -55 && Math.abs(lx) < 10) continue;
      // Skip scoreboard slots
      if (ring.y > 20 && Math.abs(lx) < 14 && Math.abs(lz) > 108) continue;
      flagEntries.push({
        lx,
        ly: ring.y,
        lz,
        yaw: -ang + Math.PI * 0.15,
        color: i % 3 === 0 ? 0x0c3b8a : i % 3 === 1 ? 0xf5c400 : 0xffffff,
      });
    }
  }

  const flagPoles = new THREE.InstancedMesh(poleGeo, poleMat, flagEntries.length);
  const flagCloths = new THREE.InstancedMesh(clothGeo, clothMat, flagEntries.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < flagEntries.length; i++) {
    const f = flagEntries[i];
    dummy.position.set(f.lx, f.ly, f.lz);
    dummy.rotation.set(0, f.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    flagPoles.setMatrixAt(i, dummy.matrix);
    flagCloths.setMatrixAt(i, dummy.matrix);
    colorTmp.setHex(f.color);
    flagCloths.setColorAt(i, colorTmp);
  }
  flagPoles.instanceMatrix.needsUpdate = true;
  flagCloths.instanceMatrix.needsUpdate = true;
  if (flagCloths.instanceColor) flagCloths.instanceColor.needsUpdate = true;
  lifeGroup.add(flagPoles, flagCloths);

  // -------------------------------------------------------------------------
  // Per-frame update
  // -------------------------------------------------------------------------
  const update = (t = 0) => {
    uTime.value = Number.isFinite(t) ? t : 0;
  };

  // Run initial frame immediately so first render is alive
  update();

  return { update };
}
