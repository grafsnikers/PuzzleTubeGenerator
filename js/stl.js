// Разбор и запись бинарных STL.
// Все координаты — в миллиметрах, как в файлах (Slic3r/Prusa по умолчанию мм).

// В бинарном STL на треугольник 50 байт: 12 float (48 байт) + 2 байта attr.
// Для удобства парсим в плотный массив по 12 float на треугольник.
export function parseSTL(buffer) {
  const view = new DataView(buffer);
  // triangleCount в заголовке может быть недостоверен у некоторых слайсеров —
  // ориентируемся на фактический размер файла.
  const n = Math.floor((buffer.byteLength - 84) / 50);
  if (n <= 0) throw new Error('Corrupted STL: file too small');
  const data = new Float32Array(n * 12);
  for (let t = 0; t < n; t++) {
    const base = 84 + t * 50;
    for (let k = 0; k < 12; k++) {
      data[t * 12 + k] = view.getFloat32(base + k * 4, true);
    }
  }
  return { triCount: n, data };
}

// Переворот модели «вверх ногами»: поворот на 180° вокруг горизонтальной оси X
// (y → 2·cy − y, z → 2·cz − z; нормали ny, nz меняют знак). Это поворот, а не
// зеркальное отражение, поэтому обход вершин (CCW) сохраняется.
// Значения по умолчанию — центр габаритов кольца (y 0..31.5, z 0..9.7).
export const RING_FLIP_Y = 15.75;
export const RING_FLIP_Z = 4.85;

export function flipSTLBuffer(buffer, cy = RING_FLIP_Y, cz = RING_FLIP_Z) {
  const view = new DataView(buffer);
  const n = Math.floor((buffer.byteLength - 84) / 50);
  const out = buffer.slice(0); // копия: заголовок и attribute-байты не трогаем
  const ov = new DataView(out);
  for (let t = 0; t < n; t++) {
    const base = 84 + t * 50;
    ov.setFloat32(base + 4, -view.getFloat32(base + 4, true), true);
    ov.setFloat32(base + 8, -view.getFloat32(base + 8, true), true);
    for (let k = 0; k < 3; k++) {
      const o = base + 12 + k * 12;
      ov.setFloat32(o + 4, 2 * cy - view.getFloat32(o + 4, true), true);
      ov.setFloat32(o + 8, 2 * cz - view.getFloat32(o + 8, true), true);
    }
  }
  return out;
}

// Поворот кольца на 180° вокруг оси цилиндра (ось Z через центр x=y=15.75):
// x → 2·cx − x, y → 2·cy − y; нормали nx, ny меняют знак.
export function rotateSTLZ180(buffer, cx = RING_FLIP_Y, cy = RING_FLIP_Y) {
  const view = new DataView(buffer);
  const n = Math.floor((buffer.byteLength - 84) / 50);
  const out = buffer.slice(0);
  const ov = new DataView(out);
  for (let t = 0; t < n; t++) {
    const base = 84 + t * 50;
    ov.setFloat32(base, -view.getFloat32(base, true), true);
    ov.setFloat32(base + 4, -view.getFloat32(base + 4, true), true);
    for (let k = 0; k < 3; k++) {
      const o = base + 12 + k * 12;
      ov.setFloat32(o, 2 * cx - view.getFloat32(o, true), true);
      ov.setFloat32(o + 4, 2 * cy - view.getFloat32(o + 4, true), true);
    }
  }
  return out;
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