import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

// The first of these files that exists next to index.html is used.
const MODEL_FILES = ["./verniercaliper.glb", "./verniercaliper__2_.glb", "./verniercaliper (2).glb"];
const SHOW_LINES = true;   // thin outlines so the numbers can be seen
const ZOOM_SPEED = 4;      // mouse wheel and pinch: higher is faster
const BUTTON_ZOOM = 2;     // each + or - press doubles or halves the size
const CLOSEST_MM = 2;      // how near you can zoom

const viewer = document.getElementById("viewer");

// Show any problem on the page itself, so nothing fails silently.
function showProblem(text) {
  const note = document.createElement("p");
  note.textContent = text;
  note.style.cssText = "position:absolute;left:12px;right:12px;top:40%;z-index:9;color:#ff7777;text-align:center";
  viewer.parentElement.appendChild(note);
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20000);
camera.position.set(0, 0, 600);
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
viewer.appendChild(renderer.domElement);

// Soft lights only. The model keeps the material it was exported with.
scene.add(new THREE.HemisphereLight(0xffffff, 0x555b63, 1.7));
const light = new THREE.DirectionalLight(0xffffff, 0.9);
light.position.set(1, 2, 3);
scene.add(light);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.zoomSpeed = ZOOM_SPEED;
controls.zoomToCursor = true;
controls.screenSpacePanning = true;
controls.minDistance = CLOSEST_MM;
controls.maxDistance = 6000;
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

const holder = new THREE.Group();
scene.add(holder);

let model = null;
let beam = null;
let movedByUser = false;
let homeDistance = 600;

controls.addEventListener("start", () => { movedByUser = true; });
controls.addEventListener("change", () => {
  // Zoomed in: one finger moves around. Zoomed out: one finger rotates.
  const near = camera.position.distanceTo(controls.target) < homeDistance * 0.6;
  controls.touches.ONE = near ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
});


const $ = (id) => document.getElementById(id);
const LC = 0.05;
const VERNIER_DIVISIONS = 20;
const MAX_MM = 100;
const EXPORT_OPENING = 143.2; // jaw opening in the exported Onshape model, in mm
const FIXED_FACE = 13.8;      // x of the fixed jaw face, in model mm
const SHAPES = {
  sphere:   { fields: ["Diameter"], make: (d) => new THREE.SphereGeometry(d / 2, 48, 32) },
  cube:     { fields: ["Side"], make: (s) => new THREE.BoxGeometry(s, s, s) },
  cylinder: { fields: ["Diameter", "Length"], make: (d, l) => new THREE.CylinderGeometry(d / 2, d / 2, l, 64) },
  cuboid:   { fields: ["Length", "Height", "Width"], make: (l, h, w) => new THREE.BoxGeometry(l, h, w) },
  cone:     { fields: ["Base diameter", "Height"], make: (d, h) => new THREE.ConeGeometry(d / 2, h, 64) },
  slab:     { fields: ["Thickness", "Height", "Width"], make: (t, h, w) => new THREE.BoxGeometry(t, h, w) },
  wire:     { fields: ["Diameter", "Length"], make: (d, l) => new THREE.CylinderGeometry(d / 2, d / 2, l, 32) }
};
const COLORS = { sphere: 0xe24f67, cube: 0x4c9de8, cylinder: 0x44c49a, cuboid: 0xe5b34a, cone: 0xa879ec, slab: 0xc5d2df, wire: 0xaab9c8 };

let slider = null, sliderHome = 0, opening = 0, selectedShape = null, object = null;
let zeroError = 0, pending = 0;

const mmText = (v) => `${(Math.abs(v) < 1e-7 ? 0 : v).toFixed(2)} mm`;
const signedMM = (v) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)} mm`;
const getCurrentFirstDimension = () => opening;
function decomposeReading(raw) {
  // Splits a reading into main-scale mm + coinciding vernier division. A negative value
  // (closed jaws with a negative zero error) is written the usual way, e.g. -0.30 = -1 mm + 14 x 0.05 mm.
  const rounded = Math.round((raw + 1e-8) / LC) * LC;
  let msr = Math.floor(rounded + 1e-8);
  let vc = Math.round((rounded - msr) / LC);
  if (vc >= VERNIER_DIVISIONS) { msr += 1; vc = 0; }
  if (vc < 0) vc = 0;
  return { msr, vc, observed: msr + vc * LC };
}
function refreshReading(trueDimension = null) {
  const dimension = trueDimension ?? getCurrentFirstDimension();
  const rawIdeal = Math.max(0, dimension);
  const rawObserved = rawIdeal + zeroError;
  const { msr, vc, observed: normalizedObserved } = decomposeReading(rawObserved);
  const vernierContribution = vc * LC;
  const finalReading = normalizedObserved - zeroError;
  $("msrValue").textContent = `${msr} mm`;
  $("vcValue").textContent = String(vc);
  $("vernierContribution").textContent = mmText(vernierContribution);
  $("observedValue").textContent = mmText(normalizedObserved);
  $("zeroErrorCalc").textContent = `${zeroError >= 0 ? "+" : "−"}${Math.abs(zeroError).toFixed(2)} mm`;
  $("zeroCorrection").textContent = `${-zeroError >= 0 ? "+" : "−"}${Math.abs(-zeroError).toFixed(2)} mm`;
  $("finalReading").textContent = mmText(finalReading);
  $("zeroValue").textContent = mmText(zeroError);
  $("roundingNote").textContent = selectedShape
    ? `Observed reading − zero error = corrected reading. Object size ${mmText(dimension)}; least count ${LC.toFixed(2)} mm.`
    : `No object selected. Move the jaws or choose an object to practise a reading.`;
  if (selectedShape) $("measurementAnswer").textContent = mmText(finalReading);
  drawScaleInset({ msr, vc, observed: normalizedObserved });
}
function showObjectPanel(hasObject) {
  // The Object Dimensions section is never empty: it shows a hint until an object is chosen.
  const fields = $("objectFields");
  const hint = $("objectHint");
  if (fields) fields.hidden = !hasObject;
  if (hint) hint.hidden = hasObject;
}
// Draw the scale's arithmetic in a crisp, responsive inset (not on the GLB texture).
function drawScaleInset(override = null) {
  const canvas = $("scaleCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dimension = getCurrentFirstDimension();
  const raw = Math.max(0, dimension) + zeroError;
  let { msr, vc } = decomposeReading(raw);
  if (override) { msr = override.msr; vc = override.vc; }
  const reading = msr + vc * LC;
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#edf1f5";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#19222c";
  ctx.font = "bold 18px Arial";
  ctx.textAlign = "left";
  ctx.fillText("MAIN SCALE  ·  1 mm per division", 24, 28);
  const x0 = 26, x1 = w - 26, visibleMM = 22;
  const pxPerMM = (x1 - x0) / visibleMM;
  // Keep the Vernier zero close to the left of the window; the 20th mark
  // spans 19 mm, so the matching division remains visible at all readings.
  const startMM = Math.floor(reading) - 1;
  const mainY = 101, vernierY = 211;
  ctx.strokeStyle = "#273340";
  ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(0, mainY); ctx.lineTo(w, mainY); ctx.stroke();
  for (let mm = startMM; mm <= startMM + visibleMM; mm++) {
    if (mm < 0) continue;
    const x = x0 + (mm - startMM) * pxPerMM;
    ctx.strokeStyle = "#252e38";
    ctx.lineWidth = mm % 5 === 0 ? 2.4 : 1.35;
    ctx.beginPath(); ctx.moveTo(x, mainY - (mm % 5 === 0 ? 35 : 23)); ctx.lineTo(x, mainY); ctx.stroke();
    if (mm % 5 === 0) {
      ctx.fillStyle = "#202b36"; ctx.font = "bold 15px Arial"; ctx.textAlign = "center";
      ctx.fillText(String(mm), x, mainY - 42);
    }
  }
  ctx.fillStyle = "#d5e3ef";
  ctx.fillRect(0, 126, w, 102);
  ctx.fillStyle = "#233445";
  ctx.font = "bold 16px Arial";
  ctx.textAlign = "left";
  ctx.fillText("VERNIER · 20 divisions = 19 mm", 24, 151);
  ctx.strokeStyle = "#4b5e70"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, vernierY); ctx.lineTo(w, vernierY); ctx.stroke();
  const vernierZeroX = x0 + (reading - startMM) * pxPerMM;
  for (let i = 0; i <= VERNIER_DIVISIONS; i++) {
    const x = vernierZeroX + i * (1 - LC) * pxPerMM;
    if (x < -5 || x > w + 5) continue;
    const coincides = i === vc;
    ctx.strokeStyle = coincides ? "#d62f40" : "#263545";
    ctx.lineWidth = coincides ? 4 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x, vernierY - (coincides ? 52 : (i % 5 === 0 ? 33 : 23)));
    ctx.lineTo(x, vernierY);
    ctx.stroke();
    if (i % 5 === 0 && x > 8 && x < w - 8) {
      ctx.fillStyle = "#243544"; ctx.font = "14px Arial"; ctx.textAlign = "center";
      ctx.fillText(String(i), x, vernierY + 24);
    }
    if (coincides) {
      ctx.fillStyle = "#d62f40";
      ctx.beginPath(); ctx.arc(x, vernierY - 60, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#a31e2c"; ctx.font = "bold 15px Arial";
      ctx.textAlign = x > w * .78 ? "right" : "left";
      // The coinciding mark is highlighted without an extra floating label.
    }
  }
  ctx.fillStyle = "#3a4a59"; ctx.font = "14px Arial"; ctx.textAlign = "left";
  ctx.fillText(`LC = 0.05 mm  ·  MSR = ${msr} mm  ·  VC = ${vc}`, 24, h - 14);
}


function setOpening(mm) {
  opening = mm;
  if (slider) slider.position.x = sliderHome + (mm - EXPORT_OPENING) / 1000;
  $("jawSlider").value = String(mm);
  $("jawValue").textContent = mmText(mm);
  refreshReading(mm);
}

function applyDimensions() {
  if (!object) return;
  const shape = SHAPES[selectedShape];
  const sizes = shape.fields.map((_, i) => parseFloat($("dim" + "ABC"[i]).value));
  if (sizes.some((v) => !(v >= 1 && v <= MAX_MM))) return;
  object.geometry.dispose();
  object.geometry = shape.make(...sizes);
  object.rotation.set(selectedShape === "wire" ? Math.PI / 2 : 0, 0, 0);
  object.geometry.computeBoundingBox();
  const size = object.geometry.boundingBox.getSize(new THREE.Vector3());
  const tall = selectedShape === "wire" ? size.z : size.y;
  // Rest the object against the fixed jaw, below the beam.
  object.position.set(FIXED_FACE + sizes[0] / 2, Math.min(-43, -23 - tall / 2), -1.5);
  $("objectDimensionsSummary").textContent = shape.fields.map((n, i) => `${n}: ${sizes[i]} mm`).join(", ");
  setOpening(sizes[0]);
}

function selectShape(name) {
  if (!slider) return;
  removeObject(false);
  selectedShape = name;
  SHAPES[name].fields.forEach((field, i) => { $("label" + "ABC"[i]).textContent = `${field} (mm)`; $("dim" + "ABC"[i]).value = 20; });
  ["A", "B", "C"].forEach((k, i) => { $("field" + k).hidden = i >= SHAPES[name].fields.length; });
  object = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: COLORS[name], metalness: 0.25, roughness: 0.35 }));
  model.userData.stand.add(object);
  document.querySelectorAll("[data-shape]").forEach((b) => b.classList.toggle("active", b.dataset.shape === name));
  showObjectPanel(true);
  $("jawSlider").disabled = true;
  $("removeButton").disabled = $("removeObjectButton").disabled = false;
  applyDimensions();
}

function removeObject(close = true) {
  if (!object) return;
  object.removeFromParent();
  object.geometry.dispose();
  object.material.dispose();
  object = selectedShape = null;
  document.querySelectorAll("[data-shape]").forEach((b) => b.classList.remove("active"));
  showObjectPanel(false);
  $("jawSlider").disabled = false;
  $("removeButton").disabled = $("removeObjectButton").disabled = true;
  if (close) setOpening(0);
}

function frame(box, pad) {
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const distance = Math.max(size.x / camera.aspect, size.y) / (2 * tan) * pad + size.z;
  controls.enableDamping = false;
  controls.update();
  controls.target.copy(center);
  camera.position.set(center.x, center.y, center.z + distance);
  controls.update();
  controls.enableDamping = true;
  return distance;
}

function fit() {
  if (!model) return;
  holder.updateMatrixWorld(true);
  homeDistance = frame(new THREE.Box3().setFromObject(beam), 1.04);
  controls.touches.ONE = THREE.TOUCH.ROTATE;
  movedByUser = false;
}

function jawsView() {
  if (!model) return;
  const o = model.userData.stand.position;
  const right = Math.max(60, FIXED_FACE + opening + 25);
  frame(new THREE.Box3(new THREE.Vector3(o.x, o.y - 65, o.z - 3), new THREE.Vector3(o.x + right, o.y + 18, o.z + 2)), 1.1);
  movedByUser = true;
}

function zoom(factor) {
  const offset = camera.position.clone().sub(controls.target);
  offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance));
  camera.position.copy(controls.target).add(offset);
  movedByUser = true;
  controls.update();
}
// Dark outlines on every face, as in Onshape, so the graduations and numbers can be read.
function addEdges(root) {
  const meshes = [];
  root.traverse((node) => { if (node.isMesh) meshes.push(node); });
  const lineMaterial = new THREE.LineBasicMaterial({ color: 0x101214 });
  for (const mesh of meshes) {
    mesh.material.polygonOffset = true;
    mesh.material.polygonOffsetFactor = 1;
    mesh.material.polygonOffsetUnits = 1;
    // Find the lines in millimetres: in metres, fine detail gets rounded away.
    const inMM = mesh.geometry.clone().scale(1000, 1000, 1000);
    const edges = new THREE.EdgesGeometry(inMM, 25).scale(0.001, 0.001, 0.001);
    mesh.add(new THREE.LineSegments(edges, lineMaterial));
    inMM.dispose();
  }
}


const draco = new DRACOLoader().setDecoderPath("https://cdn.jsdelivr.net/npm/three@0.184.0/examples/jsm/libs/draco/gltf/");
const loader = new GLTFLoader().setDRACOLoader(draco);

function setUp(gltf) {
  model = gltf.scene;
  beam = model.getObjectByName("occurrence_of_Part_1");
  slider = model.getObjectByName("occurrence_of_Part_2");
  if (!beam || !slider) { showProblem("This isn’t the expected caliper file: its two parts weren’t found."); return; }
  sliderHome = slider.position.x;
  if (SHOW_LINES) addEdges(model);
  model.scale.setScalar(1000); // metres to millimetres
  const stand = new THREE.Group();
  stand.add(model);
  holder.add(stand);
  model.userData.stand = stand;
  setOpening(0);
  stand.updateMatrixWorld(true);
  stand.position.sub(new THREE.Box3().setFromObject(beam).getCenter(new THREE.Vector3()));
  fit();
}

function loadModel(i) {
  if (i >= MODEL_FILES.length) { showProblem("Caliper file not found. Upload it next to index.html as verniercaliper.glb."); return; }
  loader.load(MODEL_FILES[i], setUp, undefined, (error) => { console.error(error); loadModel(i + 1); });
}
loadModel(0);

$("fitButton").addEventListener("click", fit);
$("jawsButton").addEventListener("click", jawsView);
$("zoomInButton").addEventListener("click", () => zoom(1 / BUTTON_ZOOM));
$("zoomOutButton").addEventListener("click", () => zoom(BUTTON_ZOOM));
$("scaleButton").addEventListener("click", () => { $("scaleInset").hidden = !$("scaleInset").hidden; drawScaleInset(); });
$("closeInsetButton").addEventListener("click", () => { $("scaleInset").hidden = true; });
$("jawSlider").addEventListener("input", () => { if (slider && !object) setOpening(Number($("jawSlider").value)); });
$("closeJawsButton").addEventListener("click", () => { if (object) removeObject(); else if (slider) setOpening(0); });
$("removeButton").addEventListener("click", () => removeObject());
$("removeObjectButton").addEventListener("click", () => removeObject());
document.querySelectorAll("[data-shape]").forEach((b) => b.addEventListener("click", () => selectShape(b.dataset.shape)));
["dimA", "dimB", "dimC"].forEach((id) => $(id).addEventListener("input", applyDimensions));

function setPending(value) {
  pending = Math.round(Math.max(-5, Math.min(5, Math.round(value / LC) * LC)) * 100) / 100;
  $("zeroValue").textContent = mmText(pending);
  $("zeroSlider").value = String(pending);
  $("zeroApplyStatus").textContent = `Pending: ${signedMM(pending)}. Tap Apply Zero Error to use it.`;
}
function applyZero() {
  zeroError = pending;
  refreshReading();
  $("zeroApplyStatus").textContent = `Applied: ${signedMM(zeroError)}. The readings and Scale view are updated.`;
}
$("zeroSlider").addEventListener("input", () => { setPending(Number($("zeroSlider").value)); $("zeroInput").value = pending.toFixed(2); });
$("zeroInput").addEventListener("input", () => { const v = parseFloat($("zeroInput").value); if (Number.isFinite(v)) setPending(v); });
$("zeroInput").addEventListener("change", () => { $("zeroInput").value = pending.toFixed(2); });
$("zeroInput").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); applyZero(); } });
$("applyZeroButton").addEventListener("click", applyZero);
$("zeroResetButton").addEventListener("click", () => { setPending(0); $("zeroInput").value = "0.00"; applyZero(); });

new ResizeObserver(() => {
  const { clientWidth: width, clientHeight: height } = viewer;
  if (!width || !height) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  if (!movedByUser) fit();
}).observe(viewer);

renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
