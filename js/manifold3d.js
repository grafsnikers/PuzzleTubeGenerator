// Обёртка над manifold-3d (vendored WASM-сборка):
// инициализация один раз, конвертация STL/треугольников в Mesh и обратно.
// Работает и в браузере, и в node (esm-loader ищет manifold.wasm рядом с модулем).
import Module from '../vendor/manifold.js';

let ready = null; // синглтон-промис инициализации

export function initManifold() {
  if (!ready) {
    ready = Module().then((inst) => {
      inst.setup?.(); // вешает Mesh/Manifold на экземпляр модуля
      return inst;
    });
  }
  return ready;
}

// STL (плотный Float32Array по 12 float на треугольник, формат stl.js) → Manifold.
// STL — «развёрнутая» сетка (каждый треугольник со своими вершинами), manifold
// требует сваренную: сначала объединяем вершины с совпадающими float32-позициями.
export function stlToManifold(M, { triCount, data }) {
  const map = new Map();
  const vp = [];
  const tv = new Uint32Array(triCount * 3);
  for (let t = 0; t < triCount; t++) {
    const o = t * 12;
    for (let v = 0; v < 3; v++) {
      const x = data[o + 3 + v * 3], y = data[o + 4 + v * 3], z = data[o + 5 + v * 3];
      const k = `${x},${y},${z}`;
      let id = map.get(k);
      if (id === undefined) { id = vp.length / 3; map.set(k, id); vp.push(x, y, z); }
      tv[t * 3 + v] = id;
    }
  }
  const mesh = new M.Mesh({ numProp: 3, vertProperties: new Float32Array(vp), triVerts: tv });
  return new M.Manifold(mesh);
}

// Manifold → формат STL-треугольников: Float32Array по 12 float
// (нормаль xyz + 3 вершины xyz). Нормали — по ориентации triVerts (CCW снаружи).
export function manifoldToTris(manifold) {
  const mesh = manifold.getMesh();
  const vp = mesh.vertProperties;
  const tv = mesh.triVerts;
  const out = new Float32Array((tv.length / 3) * 12);
  for (let t = 0; t < tv.length / 3; t++) {
    const a = tv[t * 3] * 3, b = tv[t * 3 + 1] * 3, c = tv[t * 3 + 2] * 3;
    const ax = vp[a], ay = vp[a + 1], az = vp[a + 2];
    const ux = vp[b] - ax, uy = vp[b + 1] - ay, uz = vp[b + 2] - az;
    const vx = vp[c] - ax, vy = vp[c + 1] - ay, vz = vp[c + 2] - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    const o = t * 12;
    out[o] = nx / l; out[o + 1] = ny / l; out[o + 2] = nz / l;
    out[o + 3] = ax; out[o + 4] = ay; out[o + 5] = az;
    out[o + 6] = vp[b]; out[o + 7] = vp[b + 1]; out[o + 8] = vp[b + 2];
    out[o + 9] = vp[c]; out[o + 10] = vp[c + 1]; out[o + 11] = vp[c + 2];
  }
  return out;
}