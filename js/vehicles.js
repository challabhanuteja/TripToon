// The little 3D toy vehicles. Everything is built from simple shapes in code,
// so there are no model files to download or license.
// Model space: x = forward, y = left, z = up. Each vehicle sits on z = 0.
import * as THREE from '../vendor/three.min.mjs';
import { VEHICLES } from './vehicle-list.js';

export { VEHICLES };

const INK = '#22343c', GLASS = '#2b4a5a', WHITE = '#ffffff', SKIN = '#c98a5e';
const materials = new Map();
const mat = color => {
  if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0 }));
  return materials.get(color);
};
const mesh = (geometry, color, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geometry, mat(color));
  m.position.set(x, y, z);
  return m;
};

// A side silhouette (points in x,z) pushed out to a width, with soft edges.
function slab(points, width, color, bevel = 0.05, y = 0) {
  const shape = new THREE.Shape(points.map(p => new THREE.Vector2(p[0], p[1])));
  const depth = Math.max(0.001, width - bevel * 2);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3 });
  g.rotateX(Math.PI / 2);              // shape's y becomes z
  g.translate(0, depth / 2 + y, 0);
  return mesh(g, color);
}
const block = (l, w, h, color, x, y, z, bevel = 0.04) => {
  const m = slab([[-l / 2, 0], [l / 2, 0], [l / 2, h], [-l / 2, h]], w, color, Math.min(bevel, l / 3, h / 3, w / 3));
  m.position.set(x, y, z);
  return m;
};
const wheel = (r, w, x, y, color = INK, hub = '#dfe6e8') => {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(r, r, w, 24), color));
  g.add(mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.5, w + 0.02, 16), hub));
  g.position.set(x, y, r);
  return g;
};
const ball = (r, color, x, y, z, sx = 1, sy = 1, sz = 1) => {
  const m = mesh(new THREE.SphereGeometry(r, 24, 16), color, x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
};
// A round bar between two points.
const bar = (a, b, r, color) => {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const m = mesh(new THREE.CylinderGeometry(r, r, d.length(), 10), color);
  m.position.copy(A).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
};
const ring = (r, tube, x, color = INK) => {
  const m = mesh(new THREE.TorusGeometry(r, tube, 10, 32), color, x, 0, r + tube);
  m.rotation.x = Math.PI / 2;
  return m;
};
const group = (...parts) => { const g = new THREE.Group(); g.add(...parts); return g; };

const build = {
  car() {
    const c = '#2f7df6';
    return group(
      slab([[-1, 0.2], [1, 0.2], [1.02, 0.42], [0.9, 0.56], [0.45, 0.62], [-0.95, 0.62], [-1.03, 0.5]], 0.92, c, 0.08),
      slab([[-0.82, 0.58], [0.52, 0.58], [0.2, 0.98], [-0.6, 0.98]], 0.78, GLASS, 0.05),
      slab([[-0.62, 0.92], [0.22, 0.92], [0.16, 1.03], [-0.56, 1.03]], 0.78, c, 0.04),
      ...[0.36, -0.36].map(y => ball(0.09, '#fff3c4', 0.98, y, 0.46, 0.5)),
      ...[0.36, -0.36].map(y => ball(0.08, '#ff4b4b', -1.0, y, 0.48, 0.5)),
      ...[[0.6, 1], [0.6, -1], [-0.6, 1], [-0.6, -1]].map(([x, s]) => wheel(0.23, 0.16, x, 0.42 * s)),
    );
  },
  auto() {
    const y = '#ffc61a', g = '#1f9d55';
    return group(
      slab([[-0.85, 0.2], [0.72, 0.2], [0.92, 0.36], [0.72, 0.66], [0.5, 0.7], [0.36, 0.42], [-0.05, 0.42], [-0.05, 0.62], [-0.85, 0.62]], 0.9, g, 0.05),
      slab([[-0.9, 1.12], [0.42, 1.12], [0.3, 1.32], [-0.82, 1.34]], 0.96, y, 0.06),
      slab([[-0.9, 0.55], [-0.5, 0.55], [-0.5, 1.18], [-0.9, 1.18]], 0.92, y, 0.05),
      slab([[0.52, 0.66], [0.6, 0.66], [0.42, 1.18], [0.34, 1.18]], 0.78, '#9fd4e6', 0.02),
      block(0.3, 0.7, 0.16, INK, -0.3, 0, 0.6),
      ball(0.13, SKIN, 0.12, 0, 0.98), block(0.2, 0.34, 0.34, '#c9a26b', 0.08, 0, 0.55, 0.06),
      ball(0.09, '#fff3c4', 0.88, 0, 0.5, 0.6),
      ...[1, -1].map(s => bar([-0.02, 0.42 * s, 0.6], [-0.02, 0.42 * s, 1.15], 0.025, INK)),
      wheel(0.2, 0.12, 0.72, 0), wheel(0.2, 0.12, -0.55, 0.4), wheel(0.2, 0.12, -0.55, -0.4),
    );
  },
  bus() {
    const c = '#ff7a2f';
    const windows = [];
    for (let i = 0; i < 5; i++) windows.push(block(0.36, 1.0, 0.32, GLASS, -0.98 + i * 0.44, 0, 0.68, 0.03));
    return group(
      block(2.7, 0.96, 1.0, c, 0, 0, 0.2, 0.1),
      block(2.72, 0.98, 0.12, WHITE, 0, 0, 0.46, 0.02),
      block(2.4, 0.8, 0.08, WHITE, 0, 0, 1.18, 0.03),
      ...windows,
      block(0.08, 0.84, 0.46, GLASS, 1.33, 0, 0.62, 0.02),
      ...[0.36, -0.36].map(y => ball(0.08, '#fff3c4', 1.35, y, 0.36, 0.5)),
      ...[[0.8, 1], [0.8, -1], [-0.8, 1], [-0.8, -1]].map(([x, s]) => wheel(0.24, 0.16, x, 0.42 * s)),
    );
  },
  train() {
    const coach = x => {
      const g = group(
        block(1.36, 0.72, 0.78, WHITE, 0, 0, 0.2, 0.08),
        block(1.38, 0.74, 0.14, '#1d5fd1', 0, 0, 0.3, 0.02),
        ...[-0.42, 0, 0.42].map(wx => block(0.28, 0.76, 0.24, GLASS, wx, 0, 0.58, 0.02)),
        ...[-0.42, 0.42].map(wx => block(0.4, 0.6, 0.16, INK, wx, 0, 0.04, 0.03)),
      );
      g.position.x = x;
      return g;
    };
    const engine = group(
      slab([[-0.7, 0.2], [0.98, 0.2], [1.02, 0.34], [0.52, 0.94], [0.3, 0.98], [-0.7, 0.98]], 0.74, WHITE, 0.07),
      slab([[-0.71, 0.3], [1.0, 0.3], [0.93, 0.44], [-0.71, 0.44]], 0.76, '#1d5fd1', 0.02),
      slab([[0.5, 0.68], [0.78, 0.68], [0.55, 0.93], [0.38, 0.93]], 0.6, GLASS, 0.02),
      ...[-0.42, 0].map(wx => block(0.28, 0.76, 0.24, GLASS, wx, 0, 0.58, 0.02)),
      ...[-0.4, 0.4].map(wx => block(0.4, 0.6, 0.16, INK, wx, 0, 0.04, 0.03)),
    );
    engine.position.x = 1.45;
    return group(engine, coach(0), coach(-1.46));
  },
  plane() {
    const wing = s => {
      const shape = new THREE.Shape([[0.35, 0.1], [-0.35, 0.1], [-0.72, 1.45], [-0.45, 1.45]].map(p => new THREE.Vector2(p[0], p[1] * s)));
      return mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.02, bevelSegments: 2 }), '#e9eef2', 0, 0, 0.36);
    };
    const tail = s => {
      const shape = new THREE.Shape([[-0.98, 0.05], [-1.28, 0.05], [-1.42, 0.55], [-1.26, 0.55]].map(p => new THREE.Vector2(p[0], p[1] * s)));
      return mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 }), '#e9eef2', 0, 0, 0.55);
    };
    const body = mesh(new THREE.CapsuleGeometry(0.24, 1.9, 8, 24), WHITE, 0, 0, 0.5);
    body.rotation.z = Math.PI / 2;
    const engine = s => { const e = mesh(new THREE.CapsuleGeometry(0.1, 0.22, 6, 16), '#1d5fd1', 0.12, 0.62 * s, 0.28); e.rotation.z = Math.PI / 2; return e; };
    return group(body, wing(1), wing(-1), tail(1), tail(-1), engine(1), engine(-1),
      slab([[-0.92, 0.62], [-1.3, 0.62], [-1.42, 1.18], [-1.22, 1.18]], 0.08, '#1d5fd1', 0.03),
      ball(0.17, GLASS, 1.0, 0, 0.6, 1, 0.95, 0.6));
  },
  boat() {
    const hull = new THREE.Shape();
    hull.moveTo(-1.05, -0.42); hull.lineTo(0.3, -0.42); hull.quadraticCurveTo(0.95, -0.36, 1.25, 0);
    hull.quadraticCurveTo(0.95, 0.36, 0.3, 0.42); hull.lineTo(-1.05, 0.42); hull.closePath();
    const layer = (depth, color, z) => mesh(new THREE.ExtrudeGeometry(hull, { depth, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.03, bevelSegments: 2 }), color, 0, 0, z);
    const funnel = mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.4, 20), '#ff4b4b', -0.5, 0, 1.12);
    funnel.rotation.x = Math.PI / 2;
    return group(layer(0.2, '#d8343f', 0), layer(0.2, WHITE, 0.24),
      block(1.25, 0.6, 0.32, WHITE, -0.25, 0, 0.46, 0.05), block(1.1, 0.62, 0.12, GLASS, -0.22, 0, 0.56, 0.02),
      block(0.6, 0.46, 0.22, WHITE, -0.1, 0, 0.78, 0.05), block(0.5, 0.48, 0.09, GLASS, -0.03, 0, 0.84, 0.02), funnel);
  },
  bike() {
    const c = '#e5383b';
    return group(wheel(0.32, 0.13, 0.68, 0), wheel(0.32, 0.15, -0.62, 0),
      slab([[-0.5, 0.35], [0.3, 0.32], [0.45, 0.62], [0.2, 0.78], [-0.1, 0.66], [-0.8, 0.72], [-0.75, 0.58]], 0.26, c, 0.05),
      block(0.55, 0.24, 0.08, INK, -0.35, 0, 0.68, 0.03),
      bar([0.68, 0.09, 0.32], [0.42, 0.09, 0.95], 0.035, '#8fa0a8'), bar([0.68, -0.09, 0.32], [0.42, -0.09, 0.95], 0.035, '#8fa0a8'),
      bar([0.4, 0.32, 0.98], [0.4, -0.32, 0.98], 0.035, INK), ball(0.11, '#fff3c4', 0.56, 0, 0.82, 0.7),
      ...rider(-0.22, 0.74, '#20639b', '#ffc61a', [0.38, 0.98], [0.1, 0.35], 0.16));
  },
  bicycle() {
    const c = '#12a594', p = { rear: [-0.55, 0, 0.36], seat: [-0.25, 0, 0.85], crank: [-0.05, 0, 0.34], head: [0.4, 0, 0.88], front: [0.55, 0, 0.36] };
    return group(ring(0.31, 0.04, 0.55), ring(0.31, 0.04, -0.55),
      ...[['rear', 'seat'], ['rear', 'crank'], ['crank', 'seat'], ['seat', 'head'], ['crank', 'head'], ['head', 'front']].map(([a, b]) => bar(p[a], p[b], 0.035, c)),
      bar([0.38, 0.26, 0.98], [0.38, -0.26, 0.98], 0.03, INK), bar([0.4, 0, 0.86], [0.38, 0, 0.98], 0.03, INK),
      block(0.3, 0.16, 0.07, INK, -0.27, 0, 0.86, 0.03),
      ...rider(-0.25, 0.92, '#ff7a2f', '#ffffff', [0.36, 1.0], [0, 0.3], 0.12));
  },
  walk() {
    const limb = (color, len, r) => { const g = new THREE.Group(), m = mesh(new THREE.CapsuleGeometry(r, len, 6, 14), color, 0, 0, -len / 2); m.rotation.x = Math.PI / 2; g.add(m); return g; };
    const legs = [1, -1].map(s => { const l = limb('#2b4a8b', 0.42, 0.1); l.position.set(0, 0.12 * s, 0.6); l.userData.swing = s; return l; });
    const arms = [1, -1].map(s => { const l = limb('#e5383b', 0.36, 0.075); l.position.set(0, 0.3 * s, 1.1); l.userData.swing = -s; return l; });
    const body = mesh(new THREE.CapsuleGeometry(0.21, 0.32, 8, 20), '#e5383b', 0, 0, 0.9);
    body.rotation.x = Math.PI / 2;
    return group(...legs, ...arms, body, block(0.24, 0.36, 0.46, '#ffc61a', -0.26, 0, 0.7, 0.08),
      ball(0.22, SKIN, 0.02, 0, 1.48), ball(0.235, INK, -0.03, 0, 1.53, 1, 1, 0.9));
  },
};

function rider(x, z, shirt, helmet, hand, foot, reach) {
  const shoulder = [x + 0.18, 0, z + 0.48];
  return [
    bar([x, 0, z + 0.05], shoulder, 0.16, shirt), ball(0.17, shirt, ...shoulder),
    ball(0.17, SKIN, x + 0.26, 0, z + 0.7), ball(0.195, helmet, x + 0.22, 0, z + 0.76, 1.05, 1, 0.9),
    ...[1, -1].flatMap(s => [
      bar([shoulder[0], 0.14 * s, shoulder[2]], [hand[0], 0.24 * s, hand[1]], 0.055, shirt),
      bar([x, 0.1 * s, z + 0.04], [x + 0.34, reach * s, z - 0.12], 0.075, '#2b4a5a'),
      bar([x + 0.34, reach * s, z - 0.12], [foot[0], reach * s, foot[1]], 0.065, '#2b4a5a'),
    ]),
  ];
}

const SIZE = { car: 1, auto: 1.1, bus: 0.95, train: 0.78, plane: 1.1, boat: 1, bike: 1.1, bicycle: 1.15, walk: 1.3 };
const HALF = 2.9;                      // world units from the middle to the edge of the sprite
export const SPRITE = HALF * 2;

// For a picture of one vehicle: how far up to look, and how close.
const LIFT = { walk: 1.15, bike: 0.65, bicycle: 0.7, auto: 0.6 }, CLOSE = { train: 1.75, bus: 2.1, plane: 2.1 };

export class VehicleRenderer {
  constructor(px = 512) {
    this.canvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.resize(px);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#b7c4b4', 2.1));
    const sun = new THREE.DirectionalLight('#fff6e2', 2.4);
    sun.position.set(-3, -2, 6);
    this.scene.add(sun);
    this.camera = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 0.1, 50);
    this.black = new THREE.MeshBasicMaterial({ color: '#0c2530' });
    this.models = {};
  }
  resize(px) { if (px !== this.px) { this.px = px; this.renderer.setSize(px, px, false); } }
  model(kind) {
    if (!this.models[kind]) {
      const inner = build[kind](), outer = new THREE.Group();
      inner.scale.setScalar(SIZE[kind]);
      outer.add(inner);
      outer.visible = false;
      this.scene.add(outer);
      this.models[kind] = outer;
    }
    return this.models[kind];
  }
  // Draws one vehicle into this.canvas, centred on its ground point.
  // heading and bearing are compass degrees; time drives small motions.
  render(kind, { heading = 90, bearing = 0, pitch = 50, time = 0, moving = 1, shadow = false }) {
    const k = build[kind] ? kind : 'car', outer = this.model(k), inner = outer.children[0], p = pitch * Math.PI / 180;
    for (const m of Object.values(this.models)) m.visible = m === outer;
    outer.rotation.z = (90 - (heading - bearing)) * Math.PI / 180;
    outer.scale.set(1, 1, shadow ? 0.001 : 1);
    inner.rotation.set(0, 0, 0);
    inner.position.z = 0;
    if (k === 'walk') {
      for (const part of inner.children) if (part.userData.swing) part.rotation.y = Math.sin(time * 9) * 0.6 * part.userData.swing * moving;
      inner.position.z = Math.abs(Math.sin(time * 9)) * 0.05 * moving;
    } else if (k === 'boat') {
      inner.rotation.x = Math.sin(time * 2.4) * 0.06; inner.rotation.y = Math.sin(time * 1.9) * 0.035;
    } else if (k === 'plane') {
      inner.rotation.x = Math.sin(time * 1.5) * 0.07 * moving;
    } else if (k !== 'train') {
      inner.position.z = Math.abs(Math.sin(time * 11)) * 0.025 * moving;
    }
    this.camera.position.set(0, -Math.sin(p) * 20, Math.cos(p) * 20);
    this.camera.up.set(0, Math.cos(p), Math.sin(p));
    this.camera.lookAt(0, 0, 0);
    this.scene.overrideMaterial = shadow ? this.black : null;
    this.renderer.render(this.scene, this.camera);
    return this.canvas;
  }
  // One vehicle on its own, as large as fits: for the card at the end of a recap.
  // room: more than 1 leaves some space around it.
  portrait(kind, room = 1) {
    const { camera } = this, was = camera.zoom, up = LIFT[kind] ?? 0.35;
    camera.top = HALF + up; camera.bottom = -HALF + up; camera.zoom = (CLOSE[kind] ?? 2.5) / room; camera.updateProjectionMatrix();
    const c = document.createElement('canvas');
    c.width = c.height = this.px;
    c.getContext('2d').drawImage(this.render(kind, { heading: 118, pitch: 62, moving: 0 }), 0, 0);
    camera.top = HALF; camera.bottom = -HALF; camera.zoom = was; camera.updateProjectionMatrix();
    return c;
  }
  // Small pictures for the buttons. The page uses ready-made copies in data/vehicles/,
  // made with tools/make-pictures.mjs, so it can show them before this file has loaded.
  thumbnails(px = 192) {
    const was = this.px, out = {}, c = document.createElement('canvas');
    this.resize(px * 2);
    c.width = c.height = px;
    for (const { id } of VEHICLES) {
      const g = c.getContext('2d');
      g.clearRect(0, 0, px, px);
      g.drawImage(this.portrait(id), 0, 0, px, px);
      out[id] = c.toDataURL();
    }
    this.resize(was);
    return out;
  }
}
