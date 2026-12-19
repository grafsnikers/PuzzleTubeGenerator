// Разбор и запись бинарных STL.
// Все координаты — в миллиметрах, как в файлах (Slic3r/Prusa по умолчанию мм).

// В бинарном STL на треугольник 50 байт: 12 float (48 байт) + 2 байта attr.
// Для удобства парсим в плотный массив по 12 float на треугольник.
export function parseSTL(buffer) {
  const view = new DataView(buffer);
  // triangleCount в заголовке может быть недостоверен у некоторых слайсеров —
  // ориентируемся на фактический размер файла.
  const n = Math.floor((buffer.byteLength - 84) / 50);
  if (n <= 0) throw new Error('Повреждённый STL: слишком маленький файл');
  const data = new Float32Array(n * 12);
  for (let t = 0; t < n; t++) {
    const base = 84 + t * 50;
    for (let k = 0; k < 12; k++) {
      data[t * 12 + k] = view.getFloat32(base + k * 4, true);
    }
  }
  return { triCount: n, data };
}

// Запись: triangles — плотный Float32Array по 12 float на треугольник.
export function writeSTL(triangles, header = 'PuzzleTube cipher') {
  const n = triangles.length / 12;
  const out = new ArrayBuffer(84 + n * 50);
  const view = new DataView(out);
  const hdr = header.slice(0, 79).padEnd(80, ' ');
  for (let i = 0; i < 80; i++) view.setUint8(i, hdr.charCodeAt(i));
  view.setUint32(80, n, true);
  for (let t = 0; t < n; t++) {
    const base = 84 + t * 50;
    for (let k = 0; k < 12; k++) {
      view.setFloat32(base + k * 4, triangles[t * 12 + k], true);
    }
    view.setUint16(base + 48, 0, true); // attribute byte count
  }
  return out;
}