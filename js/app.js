import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { parseSTL, writeSTL, flipSTLBuffer, rotateSTLZ180 } from './stl.js';
import { generateRing, CENTER, CELL_COUNT, cellPhi, init as initEngrave, unsupportedSymbols } from './engrave.js';
import { parseCode, firstSymbol, autofillRow } from './symbols.js';

// ---- Геометрия модели PuzzleTube ----
// Кольца надеваются на узкую часть средней детали (r≈11.05): секции
// начинаются на z = 44.125, 54.025, 63.925, 73.825 (шаг 9.9 мм, высота
// кольца 9.7 → зазор 0.2 мм). Средняя деталь ставится в свои координаты
// STL (z 0..83.8), поэтому её продольная канавка (φ≈270°) и внутренняя
// канавка колец (φ≈270°) автоматически совпадают по углу.
const RING_Z = [44.125, 54.025, 63.925, 73.825];
const TUBE_H = 83.8;
const MIDDLE_FILE = 'stlModels/PuzzleTubeV2_blank_middle.stl';
const FILES = [
  'stlModels/PuzzleTubeV2_blank_ring1.stl',
  'stlModels/PuzzleTubeV2_blank_ring2.stl',
  'stlModels/PuzzleTubeV2_blank_ring3.stl',
  'stlModels/PuzzleTubeV2_blank_ring4.stl',
];

// ---- UI ----
const $ = (id) => document.getElementById(id);
const codeInput = $('code');
const depthSlider = $('depth');
const depthVal = $('depthVal');
const btnApply = $('btnApply');
const btnExportMiddle = $('btnExportMiddle');
const statusEl = $('status');
const ringExportsWrap = $('ringExports');

depthSlider.addEventListener('input', () => {
  depthVal.textContent = `${(+depthSlider.value).toFixed(1)} mm`;
  schedulePreview();
});
// ---- Сетка ячеек: 4 кольца × CELL_COUNT ячеек ----
// gridState[кольцо][ячейка] — символ цифры. Ячейка WINDOW_CELL — оконная
// (φ=PHI_C, видна в окне-прорези): её цифра берётся из кода.
// Остальные клетки идут подряд от цифры кода по кругу: ввели 2 → 2, 3, 4, …,
// 9, 0, 1. При смене кода строка кольца перезаполняется заново.
const WINDOW_CELL = 0;
const gridWrap = $('gridWrap');
const glyphWarnEl = $('glyphWarn');
const gridState = Array.from({ length: 4 }, () => Array(CELL_COUNT).fill('0'));
const gridInputs = []; // [кольцо][ячейка] -> input

// Код → массив до 4 символов (кодовых точек, включая эмодзи).
function currentCode() {
  return parseCode(codeInput.value);
}

// Ячейки кольца для generateRing: цифра + угол на окружности.
function ringCells(r) {
  return gridState[r].map((ch, k) => ({ ch, phi: cellPhi(k), rotate90: true }));
}

// Поля → состояние (без пересчёта превью).
function syncGridInputs() {
  for (let r = 0; r < 4; r++)
    for (let k = 0; k < CELL_COUNT; k++)
      gridInputs[r][k].value = gridState[r][k];
}

// Автозаполнение кольца от символа кода (правила — в symbols.js).
function autofillRing(r) {
  const row = autofillRow(currentCode(), r, CELL_COUNT);
  for (let k = 0; k < CELL_COUNT; k++) gridState[r][k] = row[k];
  syncGridInputs();
}

function buildGridUI() {
  const grid = document.createElement('div');
  grid.className = 'grid';
  const hd = (text, cls) => {
    const d = document.createElement('div');
    d.className = 'hd' + (cls ? ' ' + cls : '');
    d.textContent = text;
    return d;
  };
  // Таблица повёрнута на 90°: колонки — кольца, строки — ячейки.
  grid.appendChild(hd(''));
  for (let r = 0; r < 4; r++) grid.appendChild(hd(`Ring ${r + 1}`));

  for (let r = 0; r < 4; r++) gridInputs.push([]);

  for (let k = 0; k < CELL_COUNT; k++) {
    const rn = document.createElement('div');
    rn.className = 'rn' + (k === WINDOW_CELL ? ' win' : '');
    rn.textContent = k === WINDOW_CELL ? `${k + 1}·win` : String(k + 1);
    if (k === WINDOW_CELL) rn.title = 'Window cell (φ=180°): character is taken from the code';
    grid.appendChild(rn);

    for (let r = 0; r < 4; r++) {
      const inp = document.createElement('input');
      inp.type = 'text';
      if (k === WINDOW_CELL) {
        inp.className = 'win';
        inp.readOnly = true;          // фиксирована кодом
        inp.title = 'Window cell: character is taken from the code';
      }
      inp.addEventListener('input', () => {
        // Один символ (кодовая точка): эмодзи-суррогатная пара не рвётся.
        const sym = firstSymbol(inp.value);
        inp.value = sym;
        gridState[r][k] = sym || '0';
        schedulePreview();
      });
      gridInputs[r][k] = inp;
      grid.appendChild(inp);
    }
  }
  gridWrap.appendChild(grid);
}

buildGridUI();
for (let r = 0; r < 4; r++) autofillRing(r);

codeInput.addEventListener('input', () => {
  // Любые символы (кодовые точки, включая эмодзи); нормализуем до 4 символов.
  const norm = currentCode().join('');
  if (codeInput.value !== norm) codeInput.value = norm;
  for (let r = 0; r < 4; r++) autofillRing(r);
  // Ввод кода: пересчёт откладывается на 1 секунду, чтобы не лагал интерфейс.
  schedulePreview(1000);
});

// ---- Render edges: острые кромки геометрии (EdgesGeometry), а не все
// рёбра треугольников, как в wireframe. Перестраивается при каждом
// изменении geometry (updatePreview).
const edgesCb = $('edges');
const edgeMat = new THREE.LineBasicMaterial({ color: 0x1a1500 });
function applyEdges() {
  for (const part of Object.values(parts)) {
    const mesh = part?.mesh;
    if (!mesh) continue;
    if (mesh.userData.edges) {
      mesh.remove(mesh.userData.edges);
      mesh.userData.edges.geometry.dispose();
      mesh.userData.edges = null;
    }
    if (edgesCb.checked) {
      const lines = new THREE.LineSegments(
        new THREE.EdgesGeometry(mesh.geometry, 20), edgeMat);
      mesh.add(lines);
      mesh.userData.edges = lines;
    }
  }
}
edgesCb.addEventListener('change', applyEdges);

// ---- 3D-просмотр ----
const viewerEl = $('viewer');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x16181d);
// Модель «лежит» горизонтально: ось Z (длина трубки) идёт вправо на экране
// (средняя деталь — слева направо, z 0..83.8), «верх» экрана — ось Y.
// Камера смотрит со стороны φ≈180°, где гравировка (оконная ячейка), строго
// с уровня оси трубы (z = TUBE_Z_MID) — иначе горизонт «заваливается».
const TUBE_Z_MID = TUBE_H / 2;                   // 41.9 мм — середина трубки
const CAM_R = 95;                                // расстояние от оси трубы
const camAngle = Math.PI;                        // φ=180°, как гравировка
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
camera.up.set(0, 1, 0);                          // Y — «верх» экрана
camera.position.set(
  CENTER + CAM_R * Math.cos(camAngle),
  CENTER + CAM_R * Math.sin(camAngle),
  TUBE_Z_MID                                    // на уровне оси трубы: горизонт ровный
);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
viewerEl.appendChild(renderer.domElement);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(CENTER, CENTER, TUBE_Z_MID);

scene.add(new THREE.AmbientLight(0xffffff, 0.9));
const dir = new THREE.DirectionalLight(0xffffff, 2.0);
dir.position.set(60, 80, 100);
scene.add(dir);
const dir2 = new THREE.DirectionalLight(0xffffff, 0.8);
dir2.position.set(-80, -40, -60);
scene.add(dir2);
const dir3 = new THREE.DirectionalLight(0xffffff, 0.6);
dir3.position.set(0, 100, -100);
scene.add(dir3);

function resize() {
  const w = viewerEl.clientWidth, h = viewerEl.clientHeight;
  if (w === 0 || h === 0) return;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(viewerEl);
resize();
(function loop() {
  requestAnimationFrame(loop);
  controls.update();
  renderer.render(scene, camera);
})();

// ---- Загрузка STL ----
const stlLoader = new STLLoader();
const parts = {}; // index -> { geometry, parsed }

async function fetchParse(url, flip = false) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Failed to load ${url}`);
  let buf = await resp.arrayBuffer();
  if (flip) {
    buf = flipSTLBuffer(buf); // кольца переворачиваем «язычком» вниз
    buf = rotateSTLZ180(buf); // и поворачиваем на 180° вокруг оси, чтобы совпало окно
  }
  const parsed = parseSTL(buf);
  const geometry = stlLoader.parse(buf);
  geometry.computeVertexNormals();
  return { geometry, parsed };
}

async function loadAll() {
  statusEl.style.display = 'block';
  statusEl.textContent = 'Loading models…';
  try {
    for (let i = 0; i < FILES.length; i++) {
      const p = await fetchParse(FILES[i], true);
      const mesh = new THREE.Mesh(
        p.geometry,
        new THREE.MeshStandardMaterial({ color: 0xffdd33, metalness: 0.1, roughness: 0.5 })
      );
      mesh.position.z = RING_Z[i];
      scene.add(mesh);
      parts[i] = { ...p, mesh };
      window.__parts = parts; // ОТЛАДКА
    }
    // Средняя деталь PuzzleTubeV2_blank_middle: полупрозрачная (40%),
    // в своих координатах STL (z 0..83.8) — горизонтально слева направо.
    // Повёрнута на 180° вокруг продольной оси трубы (ось Z в точке CENTER),
    // чтобы её канавка совпала с канавкой в кольцах.
    const mid = await fetchParse(MIDDLE_FILE);
    const middleMesh = new THREE.Mesh(
      mid.geometry,
      new THREE.MeshStandardMaterial({
        color: 0x8fe08f, metalness: 0.1, roughness: 0.5,
        transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide,
      })
    );
    middleMesh.rotation.z = Math.PI;
    // Вращение вокруг (CENTER, CENTER): p' = -p + 2·CENTER
    middleMesh.position.set(2 * CENTER, 2 * CENTER, 0);
    scene.add(middleMesh);
    parts.middle = { ...mid, mesh: middleMesh };
    // WASM manifold + шрифт — до первого превью (кэшируются внутри)
    statusEl.textContent = 'Initializing geometry…';
    await initEngrave();
    updatePreview();
    statusEl.textContent = 'Models loaded';
    setTimeout(() => { statusEl.style.display = 'none'; }, 1500);
  } catch (e) {
    statusEl.textContent = 'Load error: ' + e.message +
      ' — open the page via an HTTP server (e.g. python -m http.server)';
    console.error(e);
  }
}

// ---- Конвертация треугольников в THREE.BufferGeometry ----
function trisToGeometry(triData) {
  const n = triData.length / 12;
  const pos = new Float32Array(n * 9);
  const nrm = new Float32Array(n * 9);
  for (let t = 0; t < n; t++) {
    const o = t * 12;
    for (let k = 0; k < 3; k++) {
      pos[t*9+k*3]   = triData[o+3+k*3];
      pos[t*9+k*3+1] = triData[o+4+k*3];
      pos[t*9+k*3+2] = triData[o+5+k*3];
      nrm[t*9+k*3]   = triData[o];
      nrm[t*9+k*3+1] = triData[o+1];
      nrm[t*9+k*3+2] = triData[o+2];
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return g;
}

// Предупреждение о символах, которых нет в шрифте (такие ячейки пропускаются).
let warnToken = 0;
async function refreshGlyphWarning() {
  if (!glyphWarnEl) return;
  const token = ++warnToken;
  const syms = new Set();
  for (const row of gridState) for (const ch of row) syms.add(ch);
  const bad = await unsupportedSymbols([...syms]);
  if (token !== warnToken) return;
  if (bad.length) {
    glyphWarnEl.textContent = `The font has no glyphs for: ${bad.join(' ')} — ` +
      'these cells will be skipped during engraving.';
    glyphWarnEl.style.display = 'block';
  } else {
    glyphWarnEl.textContent = '';
    glyphWarnEl.style.display = 'none';
  }
}

// ---- Живое превью: CSG через manifold (асинхронно) ----
// Гравировка берётся из состояния сетки (gridState), а не из кода напрямую:
// код задаёт только оконную клетку. При быстром вводе устаревшие пересчёты
// отбрасываются по token.
let previewToken = 0;
async function updatePreview() {
  refreshGlyphWarning();
  const token = ++previewToken;
  const relief = +depthSlider.value;
  for (let i = 0; i < 4; i++) {
    if (!parts[i]?.mesh) continue;
    const tris = await generateRing(parts[i].parsed, ringCells(i), relief);
    if (token !== previewToken) return; // устаревший пересчёт
    const geom = trisToGeometry(tris);
    parts[i].mesh.geometry.dispose();
    parts[i].mesh.geometry = geom;
  }
  applyEdges(); // геометрия заменилась — перестроить кромки
}

// Debounce: при вводе кода/слайдера пересчёт не «залипает» —
// последний вызов выигрывает через delay мс после последнего события.
let previewTimer = 0;
function schedulePreview(delay = 120) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(updatePreview, delay);
}

btnApply.addEventListener('click', () => { clearTimeout(previewTimer); updatePreview(); });

// Загружаем модели при старте, чтобы 3D-превью отобразилось сразу.
loadAll();

// ---- Экспорт ----
// Кнопки отдельного экспорта для каждого кольца.
const ringExportButtons = [];
FILES.forEach((f, i) => {
  const btn = document.createElement('button');
  btn.textContent = `Export Ring ${i + 1}`;
  btn.dataset.ring = String(i);
  btn.addEventListener('click', () => exportRings([i], btn));
  ringExportsWrap.appendChild(btn);
  ringExportButtons.push(btn);
});

// Символ для имени файла: эмодзи/юрникод сохраняем, запрещённые в путях — в '_'.
function safeFileSymbol(sym) {
  return String(sym).replace(/[\\/:*?"<>|]/g, '_');
}

// Скачивает STL одного кольца. code — массив символов кода.
async function exportRing(i, code, relief) {
  const tris = await generateRing(parts[i].parsed, ringCells(i), relief);
  const blob = new Blob([writeSTL(tris, `PuzzleTube cipher ring${i + 1} code ${code.join('')}`)],
    { type: 'model/stl' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ring${i + 1}_code_${safeFileSymbol(code[i])}.stl`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// Экспорт набора колец; блокирует переданную кнопку на время работы.
async function exportRings(indices, btn) {
  const code = currentCode();
  if (code.length !== 4) { alert('Enter 4 code characters'); return; }
  if (!parts[0]) {
    btn.disabled = true;
    statusEl.style.display = 'block';
    statusEl.textContent = 'Loading models…';
    try { await loadAll(); } catch (e) { btn.disabled = false; return; }
  }
  const relief = +depthSlider.value;
  btn.disabled = true;
  try {
    for (const i of indices) await exportRing(i, code, relief);
  } finally {
    btn.disabled = false;
  }
}

// ---- Экспорт средней детали ----
btnExportMiddle.addEventListener('click', () => {
  if (!parts.middle) { alert('Models are still loading…'); return; }
  const blob = new Blob(
    [writeSTL(parts.middle.parsed.data, 'PuzzleTube middle')],
    { type: 'model/stl' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'PuzzleTubeV2_blank_middle.stl';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});