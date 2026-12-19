// Экспорт колец с гравировкой сетки ячеек текущим кодом (для проверки в слайсере).
//   node export_rings.mjs [код] [outdir]
//   код   — 4 цифры (по одной на кольцо), по умолчанию 2027
import { parseSTL, writeSTL } from './js/stl.js';
import { generateRing, CENTER, CELL_COUNT, cellPhi, init } from './js/engrave.js';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';

const code = (process.argv[2] || '2027').padEnd(4, '0').slice(0, 4);
const outdir = process.argv[3] || 'stl_out';
mkdirSync(outdir, { recursive: true });

// Ячейки кольца: цифры подряд от цифры кода по кругу (mod 10), ячейка 0
// (оконная, φ=PHI_C) — цифра кода.
function ringCells(i) {
  const start = +code[i] || 0;
  return Array.from({ length: CELL_COUNT }, (_, k) => ({
    ch: String((start + k) % 10),
    phi: cellPhi(k),
    rotate90: true,
  }));
}

await init(); // WASM manifold + шрифт

for (let i = 0; i < 4; i++) {
  const buf = readFileSync(`stlModels/PuzzleTubeV2_blank_ring${i + 1}.stl`);
  const parsed = parseSTL(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const cells = ringCells(i);
  const tris = await generateRing(parsed, cells, 0.5);

  // Контроль: дно канавки = R_SURFACE − relief ≈ 15.25 при relief=0.5,
  // т.е. ГЛУБЖЕ наружной стенки (~15.75). Фильтр по сектору ОКОННОЙ ячейки
  // (φ≈180°±20°), иначе в окно попадают вершины других элементов кольца
  // (r≈14.85 на кромках).
  const PHI_C = Math.PI;
  let minR = 1e9, maxR = -1e9;
  for (let t = 0; t < tris.length / 12; t++) {
    const o = t * 12;
    for (let k = 0; k < 3; k++) {
      const x = tris[o + 3 + k * 3] - CENTER, y = tris[o + 4 + k * 3] - CENTER;
      const r = Math.hypot(x, y);
      const z = tris[o + 5 + k * 3];
      let d = Math.atan2(y, x) - PHI_C;
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      if (Math.abs(d) < 0.35 && r > 14.5 && r < 15.9 && z > -0.5 && z < 10.2) {
        minR = Math.min(minR, r); maxR = Math.max(maxR, r);
      }
    }
  }
  console.log(`ring${i + 1}: ячейки [${cells.map(c => c.ch).join(' ')}], ` +
    `r в зоне окна: ${minR.toFixed(2)}..${maxR.toFixed(2)} (стенка ~15.75, дно канавки ~15.25)`);

  writeFileSync(`${outdir}/ring${i + 1}_code_${code[i]}.stl`,
    Buffer.from(writeSTL(tris, `PuzzleTube cipher ring${i + 1} code ${code}`)));
}
console.log(`записано в ${outdir}`);