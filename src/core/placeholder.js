// Fallback geometry used while (or if) the real world modules are missing.
import * as THREE from 'three/webgpu';
import * as geom from '../util/geom.js';

// Simple stand-in for the near world so props can be previewed in context.
export function placeholderGround({ cfg, mat }, parts) {
  const g = new THREE.Group();
  const b = new geom.Batcher();
  if (parts.north) {
  // slope road + sidewalks as a strip following slopeY
  const seg = 120, x0 = -4.9, x1 = 4.9;
  const pos = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const z = cfg.SLOPE.zStart + (cfg.SLOPE.zEnd - cfg.SLOPE.zStart) * (i / seg);
    const y = cfg.slopeY(z);
    pos.push(x0, y + 0.15, z, -3, y + 0.15, z, -3, y, z, 3, y, z, 3, y + 0.15, z, x1, y + 0.15, z);
    if (i < seg) for (let k = 0; k < 5; k++) { const a = i * 6 + k, c = a + 6; idx.push(a, a + 1, c, a + 1, c + 1, c); }
  }
  const road = new THREE.BufferGeometry();
  road.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); road.setIndex(idx); road.computeVertexNormals();
  b.add(road, mat('asphalt-old'));
  // flanking ground (private plots)
  for (const side of [-1, 1]) {
    const gg = new THREE.PlaneGeometry(60, 240, 1, 60); gg.rotateX(-Math.PI / 2);
    const p = gg.attributes.position;
    for (let i = 0; i < p.count; i++) { const z = p.getZ(i) - 120 - 2.15; p.setZ(i, z); p.setY(i, cfg.slopeY(z) + 0.6); p.setX(i, p.getX(i) + side * 34.9); }
    gg.computeVertexNormals(); b.add(gg, mat('grass'));
  }
  }
  if (parts.track) {
  // crossing deck & track
  b.add(geom.boxGeometryMeters(10.4, 0.3, 4.3), mat('asphalt'), { position: [0, -0.15, 0] });
  b.add(geom.boxGeometryMeters(cfg.TRACK.xMax - cfg.TRACK.xMin, 0.3, 2.7), mat('ballast'), { position: [0, -0.3, 0] });
  for (const s of [-1, 1]) b.add(new THREE.BoxGeometry(cfg.TRACK.xMax - cfg.TRACK.xMin, 0.14, 0.065), mat('rail-head'), { position: [0, -0.07, s * (cfg.TRACK.gauge / 2 + 0.0325)] });
  }
  const L = 1200;
  if (parts.south) {
  // Route 134 + sidewalks + parapet
  b.add(geom.boxGeometryMeters(L, 0.4, 8.6), mat('asphalt'), { position: [0, cfg.R134.y - 0.2, 7.7] });
  b.add(geom.boxGeometryMeters(L, 0.55, 2.6), mat('sidewalk'), { position: [0, cfg.R134.y - 0.125, 13.3] });
  b.add(geom.boxGeometryMeters(L, 0.55, 1.25), mat('sidewalk'), { position: [0, cfg.R134.y - 0.125, 2.78] });
  b.add(geom.boxGeometryMeters(L, 0.8, 0.3), mat('concrete'), { position: [0, cfg.R134.y + 0.15 + 0.4, 14.75] });
  // seawall + beach
  const sw = new THREE.PlaneGeometry(L, 1, 1, 1); sw.rotateX(-Math.PI / 2);
  const sp = sw.attributes.position;
  for (let i = 0; i < sp.count; i++) { const front = sp.getZ(i) > 0; sp.setZ(i, front ? cfg.SHORE.seawallFootZ : cfg.SHORE.seawallTopZ); sp.setY(i, front ? cfg.SHORE.beachTopY : cfg.R134.y + 0.15); }
  sw.computeVertexNormals(); b.add(sw, mat('concrete-weathered'));
  const beach = new THREE.PlaneGeometry(L, 300, 1, 80); beach.rotateX(-Math.PI / 2);
  const bp = beach.attributes.position;
  for (let i = 0; i < bp.count; i++) { const z = bp.getZ(i) + 150 + cfg.SHORE.seawallFootZ; bp.setZ(i, z); bp.setY(i, cfg.beachY(z)); }
  beach.computeVertexNormals(); b.add(beach, mat('sand'));
  }
  g.add(b.build('placeholder'));
  if (!parts.sea) return g;
  // sea
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.MeshStandardNodeMaterial({ color: 0x0b2a33, roughness: 0.08, metalness: 0 }));
  sea.rotation.x = -Math.PI / 2; sea.position.set(0, cfg.SEA_LEVEL, 20000 - 30);
  g.add(sea);
  return g;
}

