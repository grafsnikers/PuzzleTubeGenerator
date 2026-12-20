// Экспорт колец с гравировкой сетки ячеек текущим кодом (для проверки в слайсере).
//   node export_rings.mjs [код] [outdir]
//   код   — 4 цифры (по одной на кольцо), по умолчанию 2027
import { parseSTL, writeSTL, flipSTLBuffer, rotateSTLZ180 } from './js/stl.js';
import { generateRing, CENTER, CELL_COUNT, cellPhi, init } from './js/engrave.js';
import { parseCode, autofillRow } from './js/symbols.js';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';

// Код — до 4 символов (цифры, буквы, прочие символы), недостающие → '0'.
const code = parseCode(process.argv[2] || '2027');
while (code.length < 4) code.push('0');
const outdir = process.argv[3] || 'stl_out';
mkdirSync(outdir, { recursive: true });

// Ячейки кольца: ряд от символа кода по правилам symbols.js,
// ячейка 0 (оконная, φ=PHI_C) — символ кода.
function ringCells(i) {
  return autofillRow(code, i, CELL_COUNT).map((ch, k) => ({
    ch,
    phi: cellPhi(k),
    rotate90: true,
  }));
}

await init(); // WASM manifold + шрифт

for (let i = 0; i < 4; i++) {
  const buf = readFileSync(`stlModels/PuzzleTubeV2_blank_ring${i + 1}.stl`);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const parsed = parseSTL(rotateSTLZ180(flipSTLBuffer(ab))); // перевёрнуто «язычком» вниз + поворот на 180° вокруг оси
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
    Buffer.from(writeSTL(tris, `PuzzleTube cipher ring${i + 1} code ${code.join('')}`)));
}
console.log(`записано в ${outdir}`);