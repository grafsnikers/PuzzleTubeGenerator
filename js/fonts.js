// Векторные контуры цифр 0-9 из TTF-шрифта (opentype.js).
// Контуры глифа → полилинии в локальной системе U,V (мм) на развёртке.
// В opentype.js ось Y направлена вверх; здесь V — вниз, как на стенке цилиндра.
import * as opentype from '../vendor/opentype.mjs';


let fontPromise = null;

// Загрузка и разбор шрифта один раз (кэш промиса).
export function loadFont(url) {
  if (!fontPromise) {
    // В браузере вызывающий передаёт url; без аргумента — путь из import.meta.url (node).
    const u = url ?? new URL('../fonts/LiberationSans-Bold.ttf', import.meta.url).href;
    // В node file://-ссылку через fetch не всякая среда тянет — читаем fs.
    const bufP = u.startsWith('file:')
      ? import('fs').then(({ readFileSync }) => {
          const b = readFileSync(new URL(u));
          return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
        })
      : fetch(u).then((r) => {
          if (!r.ok) throw new Error(`Failed to load font ${u}`);
          return r.arrayBuffer();
        });
    fontPromise = bufP.then((buf) => opentype.parse(buf));
  }
  return fontPromise;
}

// Разбиваем команды opentype Path на полилинии (в координатах шрифта, em*fontSize).
// Кривые (Q/C) аппроксимируются отрезками с хордой ≤ tol (в тех же единицах).
function commandsToPolylines(cmds, tol) {
  const polys = [];
  let cur = null;
  const push = (x, y) => { cur.push([x, y]); };
  for (const c of cmds) {
    switch (c.type) {
      case 'M':
        cur = [[c.x, c.y]];
        polys.push(cur);
        break;
      case 'L':
        if (cur) push(c.x, c.y);
        break;
      case 'Q': {
        if (!cur) break;
        const [x0, y0] = cur[cur.length - 1];
        const steps = Math.max(2, Math.ceil(Math.hypot(c.x1 - x0, c.y1 - y0) / tol));
        for (let i = 1; i <= steps; i++) {
          const t = i / steps, mt = 1 - t;
          push(mt * mt * x0 + 2 * mt * t * c.x1 + t * t * c.x,
               mt * mt * y0 + 2 * mt * t * c.y1 + t * t * c.y);
        }
        break;
      }
      case 'C': {
        if (!cur) break;
        const [x0, y0] = cur[cur.length - 1];
        const len = Math.hypot(c.x1 - x0, c.y1 - y0) + Math.hypot(c.x2 - c.x1, c.y2 - c.y1) +
                    Math.hypot(c.x - c.x2, c.y - c.y2);
        const steps = Math.max(2, Math.ceil(len / tol));
        for (let i = 1; i <= steps; i++) {
          const t = i / steps, mt = 1 - t;
          push(mt*mt*mt*x0 + 3*mt*mt*t*c.x1 + 3*mt*t*t*c.x2 + t*t*t*c.x,
               mt*mt*mt*y0 + 3*mt*mt*t*c.y1 + 3*mt*t*t*c.y2 + t*t*t*c.y);
        }
        break;
      }
      case 'Z':
        if (cur && cur.length) push(cur[0][0], cur[0][1]); // замыкаем
        break;
    }
  }
  return polys;
}

// Есть ли в шрифте настоящий глиф для символа (не .notdef и не пустой).
// Символ — одна кодовая точка; последовательности из нескольких кодексов
// (например составные эмодзи) считаются неподдерживаемыми.
export function hasGlyph(font, ch) {
  const cps = Array.from(String(ch ?? ''));
  if (cps.length !== 1) return false;
  const glyph = font.charToGlyph(cps[0]);
  return !!glyph && glyph.index !== 0 && !!glyph.path && glyph.path.commands.length > 0;
}

// Узкие символы: их нельзя растягивать по ширине до targetW — иначе i/I/l/j
// превращаются в прямоугольники. Масштабируем пропорционально по высоте.
const NARROW_SYMBOLS = new Set(['i', 'I', 'l', 'j']);

// Глиф символа → массив замкнутых полилиний в мм (U,V), с bbox'ом в (0,0)..(w,h).
// targetW/targetH — размер глифа в мм ДО поворота: глиф РАСТЯГИВАЕТСЯ
// до габаритов targetW×targetH (независимые масштабы X/Y — пропорции глифа
// не сохраняются, иначе узкие пропорциональные цифры выглядели бы сплющенными).
// Исключение — NARROW_SYMBOLS: для них сохраняются пропорции (sx = sy).
// При rotate90 — после растяжения поворот на 90° по часовой (u,v)→(−v,u):
// итоговые габариты меняются местами (ширина↔высота). Знак поворота выверен
// по базису камеры app.js (Three.js lookAt: screen-right=cross(f,up),
// screen-up=cross(right,f)): «верх» глифа должен уйти вдоль касательной
// (s,−c) — наверх на экране, «право» — вдоль +z. Поворот (v,−u) даёт
// перевёрнутую (на 180°) цифру — проверено проекцией углов глифа.
export function glyphContours(font, ch, { targetW, targetH, tol = 0.02, rotate90 = false } = {}) {
  if (!hasGlyph(font, ch)) return [];
  const glyph = font.charToGlyph(ch);
  const cmds = glyph.path.commands;
  // 1. BBox в единицах em (консервативно — с контрольными точками кривых).
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const c of cmds) {
    for (const [x, y] of [[c.x, c.y], [c.x1, c.y1], [c.x2, c.y2]]) {
      if (x === undefined) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  const gw = x1 - x0, gh = y1 - y0;
  // 2. Независимые масштабы: em → мм (tol переводим в em-юниты через X-масштаб).
  // Для узких символов (i, I, l, j) — единый масштаб по высоте, без растяжения.
  const sy = targetH / gh;
  const sx = NARROW_SYMBOLS.has(ch) ? sy : targetW / gw;
  const polys = commandsToPolylines(cmds, tol / sx);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  // 3. Преобразование: em → мм, центрирование, инверсия Y (шрифт Y вверх → V вниз)
  const transform = ([x, y]) => {
    let u = (x - cx) * sx;
    let v = (cy - y) * sy;
    if (rotate90) { const t = u; u = -v; v = t; }
    return [u, v];
  };
  const out = polys.map(poly => poly.map(transform));
  // 4. Нормализуем bbox к (0,0)
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const poly of out) for (const [u, v] of poly) {
    if (u < u0) u0 = u; if (u > u1) u1 = u;
    if (v < v0) v0 = v; if (v > v1) v1 = v;
  }
  return out.map(poly => poly.map(([u, v]) => [u - u0, v - v0]));
}