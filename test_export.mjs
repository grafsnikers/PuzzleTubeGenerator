import { parseSTL } from './js/stl.js';
import { readFileSync } from 'fs';
import { globSync } from 'fs';

// Найди экспортированные файлы
const files = globSync('ring*.stl');
console.log('Найдено файлов:', files.length);

for (const f of files.slice(0, 2)) {
  const buf = readFileSync(f);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const parsed = parseSTL(ab);
  
  const CENTER = 15.75, R_CORE = 12.23;
  let raised = 0, total = 0;
  for (let t = 0; t < parsed.triCount; t++) {
    const o = t * 12;
    for (let k = 0; k < 3; k++) {
      const x = parsed.data[o + 3 + k * 3];
      const y = parsed.data[o + 4 + k * 3];
      const r = Math.hypot(x - CENTER, y - CENTER);
      total++;
      if (r > R_CORE + 0.1) raised++;
    }
  }
  console.log(`${f}: ${raised}/${total} вершин подняты (r > ${R_CORE + 0.1})`);
}
