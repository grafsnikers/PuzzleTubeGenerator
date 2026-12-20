// Разбор кода на символы и автозаполнение ряда ячеек кольца.
// Символ — одна кодовая точка Unicode (включая эмодзи, суррогатные пары).
// Правила автозаполнения:
//   цифры 0–9          — по кругу;
//   русские буквы      — по кругу А–Я+Ё с сохранением регистра;
//   латинские буквы    — по кругу A–Z / a–z с сохранением регистра;
//   прочие символы     — повтор одного и того же символа.

const DIGITS = '0123456789';
const RU_UPPER = 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ';
const RU_LOWER = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';
const LAT_UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LAT_LOWER = 'abcdefghijklmnopqrstuvwxyz';

// Строка кода → массив до 4 символов (по кодовым точкам).
// Пробельные и управляющие символы отбрасываются.
export function parseCode(input) {
  const out = [];
  for (const ch of Array.from(String(input ?? ''))) {
    if (ch.trim() === '') continue;
    if (/[\u0000-\u001f\u007f]/.test(ch)) continue;
    out.push(ch);
    if (out.length === 4) break;
  }
  return out;
}

// Первый символ строки (одна кодовая точка) или пустая строка.
export function firstSymbol(input) {
  for (const ch of Array.from(String(input ?? ''))) return ch;
  return '';
}

// Ряд из count символов, начинающийся с symbol, по правилам выше.
export function autofillSeries(symbol, count = 8) {
  const ch = firstSymbol(symbol) || '0';
  let alphabet = null;
  if (DIGITS.includes(ch)) alphabet = DIGITS;
  else if (RU_UPPER.includes(ch)) alphabet = RU_UPPER;
  else if (RU_LOWER.includes(ch)) alphabet = RU_LOWER;
  else if (LAT_UPPER.includes(ch)) alphabet = LAT_UPPER;
  else if (LAT_LOWER.includes(ch)) alphabet = LAT_LOWER;

  if (!alphabet) return Array.from({ length: count }, () => ch);

  const start = alphabet.indexOf(ch);
  const out = [];
  for (let k = 0; k < count; k++) out.push(alphabet[(start + k) % alphabet.length]);
  return out;
}

// Ряд ячеек кольца ringIndex по коду (строка или массив символов).
// Если в коде нет символа для этого кольца — начинаем с '0'.
export function autofillRow(code, ringIndex, count = 8) {
  const syms = typeof code === 'string' ? parseCode(code) : code;
  const start = syms?.[ringIndex] ?? '0';
  return autofillSeries(start, count);
}
