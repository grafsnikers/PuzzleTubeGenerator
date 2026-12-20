// Тест гравировки: прогоняет generateRing по blank-кольцу и печатает
// ASCII-развёртку канавки (вершины глубже стенки), вид снаружи:
// +U вправо, +z вверх. Дополнительно проверяет watertight-сетку (manifold).
import { parseSTL, flipSTLBuffer, rotateSTLZ180 } from './js/stl.js';
import { generateRing, CENTER } from './js/engrave.js';
import { initManifold, stlToManifold } from './js/manifold3d.js';
import { readFileSync } from 'fs';

const buf = readFileSync('stlModels/PuzzleTubeV2_blank_ring1.stl');
const parsed = parseSTL(rotateSTLZ180(flipSTLBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))));

const relief = 0.5;
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const rotate90 = process.argv.includes('--rot90');
const chars = Array.from(args.join('') || '2037');

//watertight-проверка через manifold
const M = await initManifold();

// Угол оконной ячейки (совпадает с PHI_C в engrave.js) — используется и для
// гравировки, и для фильтрации вершин канавки в ASCII-развёртке ниже.
const PHI_C = Math.PI;

for (const ch of chars) {
  // Тест гравирует ОДНУ цифру в оконную ячейку (φ=PHI_C) — так ASCII-развёртка
  // ниже остаётся сопоставимой с прежним выводом.
  const tris = await generateRing(parsed, [{ ch, phi: PHI_C }], relief, { rotate90 });
  const n = tris.length / 12;

  // Watertight: результат должен конструироваться как Manifold без ошибок
  const mf = stlToManifold(M, { triCount: n, data: tris });
  const status = mf.status();
  console.log(`цифра '${ch}': треугольников ${n}, статус manifold: ${status}, объём ${mf.volume().toFixed(1)} мм³`);
  if (status !== 'NoError' || mf.isEmpty()) {
    console.error('ПРОВАЛ: сетка не watertight');
    process.exit(1);
  }

  // Вершины канавки: r < R_REF − 0.1 в зоне цифры (глубже стенки)
  const dphi = (x, y) => {
    let d = Math.atan2(y - CENTER, x - CENTER) - PHI_C;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  };
  // Канавка = вершины в зоне цифры с 14.5 < r < 15.72 (стенка ~15.75,
  // дно канавки = 15.75 − relief; внутренняя полость кольца < 12.8 отсечена)
  const pts = [];
  for (let t = 0; t < n; t++) {
    const o = t * 12;
    for (let k = 0; k < 3; k++) {
      const x = tris[o + 3 + k * 3], y = tris[o + 4 + k * 3];
      const r = Math.hypot(x - CENTER, y - CENTER);
      const z = tris[o + 5 + k * 3];
      const d = dphi(x, y);
      if (r > 14.5 && r < 15.72 && Math.abs(d) < 0.37 && z > -0.5 && z < 10.2) pts.push([x, y, z]);
    }
  }
  const W = 76, H = 34;
  const grid = Array.from({ length: H }, () => new Array(W).fill('.'));
  for (const [x, y, z] of pts) {
    // Снаружи φ растёт влево → инвертируем для правильного вида
    const d = -dphi(x, y) * 180 / Math.PI;
    const u = Math.round((d + 21) / 42 * (W - 1));
    const v = Math.round((1 - (z + 0.5) / 10.7) * (H - 1));
    if (u >= 0 && u < W && v >= 0 && v < H) grid[v][u] = '#';
  }
  console.log(`=== цифра '${ch}': вершин канавки ${pts.length} ===`);
  console.log('ASCII-рендер (φ-развёртка; браузер рендерит правильно через 3D-камеру)');
  for (const row of grid) console.log(row.join(''));
}
console.log('OK: все сетки watertight');