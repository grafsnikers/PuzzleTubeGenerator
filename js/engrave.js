// Генерация кольца с углублённой цифрой (гравировка на НАРУЖНОЙ стенке).
// Пайплайн: глиф цифры (opentype.js) → полилинии U,V (мм на развёртке) →
// CrossSection + Manifold.extrude (встроенная триангуляция; отверстия у 0/8/9 —
// отдельные контуры) → аффинное разворачивание в «радиальную пирогу» →
// Mesh.boolean(Subtract) с кольцом.
// Чистый модуль без DOM/Three.js — используется и приложением, и тестами.

import { loadFont, glyphContours, hasGlyph } from './fonts.js';
import { initManifold, stlToManifold, manifoldToTris } from './manifold3d.js';

// ---- Геометрия модели PuzzleTube (измерено по STL в stlModels/) ----
export const CENTER = 15.75; // ось цилиндра x=y=15.75 (ø31.5 мм)

// ---- Параметры гравировки ----
const R_SURFACE = 15.75;               // радиус наружной поверхности стенки (замерен rmax≈15.755), мм
const DIGIT_W = 7.5;                   // ширина цифры на развёртке, мм
const DIGIT_Z0 = 1.0, DIGIT_Z1 = 8.7;  // вертикальный диапазон цифры в прямом положении (стенка z 0.4..9.3)
const DIGIT_H = DIGIT_Z1 - DIGIT_Z0;   // 7.7 мм
const PHI_C = Math.PI;                 // цифра центрируется на φ=180° — центр окна-прорези
                                       // (на одну ячейку назад от прежних 225°)
const WALL_Z_MID = 4.85;               // середина высоты стенки (z 0..9.7): цифра центрируется по z
const R_MARGIN = 1.5;                  // призма выступает за наружную поверхность на эту величину, мм
const R_UNDER = 3.0;                   // призма выдавливается на эту величину глубже дна канавки, мм

// ---- Сетка ячеек на кольце ----
// Кольцо размечено канавками (r=15.30) через 45° — 8 ячеек с центрами
// 0, 45, 90, … 315°. Ячейка 0 стоит на φ=PHI_C=180° (оконная клетка).
// Шаг 45° (а не 40°): иначе цифры не попадают в ячейки, кроме основной.
export const CELL_COUNT = 8;

// Угол ячейки i из n на кольце (рад). Ячейка 0 → PHI_C, далее по +φ.
export function cellPhi(i, n = CELL_COUNT) {
  return PHI_C + i * (2 * Math.PI / n);
}

let M = null;        // инициализированный экземпляр manifold (после init)
let font = null;     // загруженный шрифт

// Инициализация WASM + шрифта: дождаться ДО первого generateRing.
export async function init() {
  if (!M) M = await initManifold();
  if (!font) font = await loadFont();
}

// Символы, для которых в шрифте нет глифа (будут пропущены при гравировке).
// Принимает строку или массив символов; возвращает уникальные неподдерживаемые.
export async function unsupportedSymbols(symbols) {
  await init();
  const out = [];
  const seen = new Set();
  for (const raw of symbols ?? []) {
    const ch = String(raw ?? '');
    if (!ch || seen.has(ch)) continue;
    seen.add(ch);
    if (!hasGlyph(font, ch)) out.push(ch);
  }
  return out;
}

// Кэш контуров глифа: символ+поворот → полилинии U,V в мм.
const contourCache = new Map();

// Призма-«пирог» для цифры в глобальных координатах кольца.
// relief — глубина канавки ПОД наружной поверхностью стенки (мм).
// phi — угол ячейки на кольце (рад); ячейка 0 = PHI_C (оконная клетка).
// Возвращает Manifold — ПРИЗМУ БЕЗ вычета дна канавки: общий стержень-цилиндр
// вычитается один раз в generateRing для всех ячеек сразу (см. там же).
function buildPrism(ch, rotate90, relief, phi) {
  const key = `${ch}|${rotate90}`;
  let polys = contourCache.get(key);
  if (!polys) {
    // targetW/H — размер глифа ДО поворота: glyphContours РАСТЯГИВАЕТ его до
    // габаритов targetW×targetH (независимые масштабы X/Y) и сам поворачивает
    // при rotate90 — после поворота габариты меняются местами.
    polys = glyphContours(font, ch, {
      targetW: DIGIT_W, targetH: DIGIT_H, rotate90,
    });
    contourCache.set(key, polys);
  }
  if (!polys.length) return null; // нет глифа в шрифте — ячейку пропускаем

  // Перевод U,V (мм на развёртке) → (дуга, высота) в координатах призмы,
  // с центрированием контура по фактическому bbox: X — дуга в мм (0 на φ=phi,
  // φ = phi − X/R_SURFACE), Y — высота глифа (0..vMax).
  let uMin = Infinity, uMax = -Infinity, vMax = -Infinity;
  for (const poly of polys) for (const [u, v] of poly) {
    if (u < uMin) uMin = u; if (u > uMax) uMax = u;
    if (v > vMax) vMax = v;
  }
  const uMid = (uMin + uMax) / 2;
  const contours = polys.map(poly => poly.map(([u, v]) => [u - uMid, v]));
  const z0 = WALL_Z_MID - vMax / 2; // цифра центрируется по высоте стенки

  // 1. Выдавливание глифа радиально: от t0 = R_IN − R_UNDER (ниже дна канавки)
  //    до R_SURFACE + R_MARGIN (за наружной поверхностью). ВАЖНО: 6-й аргумент
  //    extrude — center; true выдавливает призму из −height/2 и смещает дно
  //    канавки. Нужен режим по умолчанию (center=false): выдавливание 0..height.
  const R_IN = R_SURFACE - relief; // радиус дна канавки: глубина `relief` от поверхности
  const t0 = R_IN - R_UNDER;
  const height = R_SURFACE + R_MARGIN - t0;
  let prism = M.Manifold.extrude(contours, height);
  const st = prism.status();
  if (st !== 'NoError') throw new Error(`Призма '${ch}': ${st}`);
  if (prism.isEmpty()) throw new Error(`Призма '${ch}': пустая (проверьте обход контура)`);

  // 2. Аффинное разворачивание: локальная (X, Y, Z=t) →
  //    глобальная (CENTER + (t0+t)·(c,s) + X·(s,−c), z0 + Y).
  //    Столбец X — ЕДИНИЧНОЕ касательное (s,−c): производная развёртки
  //    φ = phi − X/R_SURFACE по X (dP/dX = (s,−c), без множителя 1/R!).
  //    Дуга проецируется по касательной: боковые стенки канавки — вертикальные
  //    плоскости на расстоянии |X| от оси; ширина на поверхности совпадает с
  //    целевой с ошибкой ~1% (хорда vs дуга).
  //    Выдавливание (t) идёт радиально наружу: Z → (c, s, 0).
  //    Mat4 — column-major, 16 элементов.
  //    База (X,Y,Z) — поворот всей конструкции вокруг оси Z на угол phi, поэтому
  //    ориентация глифа одинакова для любой ячейки (проверено на φ=PHI_C).
  const s = Math.sin(phi), c = Math.cos(phi);
  prism = prism.transform([
     s, -c, 0, 0, // столбец X: единичное касательное (s, −c)
     0,  0, 1, 0, // столбец Y: Y → z
     c,  s, 0, 0, // столбец Z: радиальное наружу (вектор (c,s))
     CENTER + t0 * c, CENTER + t0 * s, z0, 0, // перенос: t0 по радиали, z0 по z
  ]);
  return prism;
}

// Стержень-цилиндр радиуса R_IN: вычитается из призм, чтобы дно канавки было
// ЦИЛИНДРИЧЕСКИМ, а не плоской касательной плоскостью. Без него глубина убывает
// к краям глифа (стрелка прогиба X²/(2R) ≈ 0.5 мм при |X| = 3.9 мм):
// неглубокая гравировка (0.3..0.5 мм) исчезала бы по контуру цифры.
function coreCylinder(relief) {
  const R_IN = R_SURFACE - relief;
  return M.Manifold.cylinder(12, R_IN).translate([CENTER, CENTER, -1]);
}

// Главная точка входа: кольцо + ячейки → STL-треугольники.
// parsed — формат stl.js ({triCount, data}).
// cells — массив ячеек [{ch, phi, rotate90}]:
//   ch       — символ цифры;
//   phi      — угол ячейки на кольце (рад), по умолчанию PHI_C (оконная клетка);
//   rotate90 — повернуть цифру на 90° (переопределяет опцию generateRing).
// relief — глубина канавки под наружной поверхностью стенки (r=15.75), мм.
// Все призмы объединяются в один инструмент и вычитаются из кольца ОДНОЙ операцией
// (дно канавки — общий стержень-цилиндр), поэтому 8 ячеек стоят дешевле, чем
// девять отдельных boolean.
// Возврат — Float32Array по 12 float на треугольник (writeSTL/трисToGeometry).
export async function generateRing(parsed, cells, relief, { rotate90 = false } = {}) {
  await init();
  const ring = stlToManifold(M, parsed);
  if (!cells.length) return manifoldToTris(ring);

  let tool = null;
  for (const cell of cells) {
    const { ch, phi = PHI_C, rotate90: rot = rotate90 } = cell;
    const prism = buildPrism(ch, rot, relief, phi);
    if (!prism) continue; // символ без глифа в шрифте — пропускаем
    tool = tool ? tool.add(prism) : prism;
  }
  if (!tool) return manifoldToTris(ring); // ни одной гравируемой ячейки
  // Цилиндрическое дно канавки: вычесть стержень-цилиндр радиуса R_IN.
  const result = ring.subtract(tool.subtract(coreCylinder(relief)));
  const st = result.status();
  if (st !== 'NoError') throw new Error(`CSG: ${st}`);
  if (result.isEmpty()) throw new Error('CSG: пустой результат');
  return manifoldToTris(result);
}