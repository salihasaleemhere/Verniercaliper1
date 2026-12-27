import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

const MODEL_URL = "./verniercaliper.glb";
const SHOW_LINES = true;   // thin outlines so the numbers can be seen
const ZOOM_SPEED = 4;
const BUTTON_ZOOM = 2;
const CLOSEST_MM = 2;

const $ = (id) => document.getElementById(id);
const viewer = $("viewer");

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20000);
camera.position.set(0, 0, 600);
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
viewer.appendChild(renderer.domElement);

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

let stand = null, beam = null, movedByUser = false, homeDistance = 600;

controls.addEventListener("start", () => { movedByUser = true; });
controls.addEventListener("change", () => {
  const near = camera.position.distanceTo(controls.target) < homeDistance * 0.6;
  controls.touches.ONE = near ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
});

const LC = 0.05;
const DIVISIONS = 20;
const MAX_MM = 100;
const EXPORT_OPENING = 143.2;
const FIXED_FACE = 13.8;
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

let slider = null, sliderHome = 0, opening = 0, shapeName = null, object = null;
let zeroError = 0, pending = 0;

const mm = (v) => `${(Math.abs(v) < 1e-7 ? 0 : v).toFixed(2)} mm`;
const signed = (v) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)} mm`;

function split(raw) {
  const rounded = Math.round((raw + 1e-8) / LC) * LC;
  let msr = Math.floor(rounded + 1e-8);
  let vc = Math.round((rounded - msr) / LC);
  if (vc >= DIVISIONS) { msr += 1; vc = 0; }
  if (vc < 0) vc = 0;
  return { msr, vc, observed: msr + vc * LC };
}

function refreshReading() {
  const { msr, vc, observed } = split(opening + zeroError);
  const final = observed - zeroError;
  $("msrValue").textContent = `${msr} mm`;
  $("vcValue").textContent = String(vc);
  $("vernierContribution").textContent = mm(vc * LC);
  $("observedValue").textContent = mm(observed);
  $("zeroErrorCalc").textContent = signed(zeroError);
  $("zeroCorrection").textContent = signed(-zeroError);
  $("finalReading").textContent = mm(final);
  $("zeroValue").textContent = mm(zeroError);
  $("roundingNote").textContent = shapeName
    ? `Observed reading − zero error = corrected reading. Object size ${mm(opening)}; least count 0.05 mm.`
    : "No object selected. Move the jaws or choose an object to practise a reading.";
  if (shapeName) $("measurementAnswer").textContent = mm(final);
  drawScale();
}

function drawScale() {
  const canvas = $("scaleCanvas");
  const ctx = canvas.getContext("2d");
  const { msr, vc, observed } = split(opening + zeroError);
  const w = canvas.width, h = canvas.height;
  const start = Math.floor(observed) - 1;
  const px = (w - 52) / 22;
  const line = (x, y1, y2, width, color) => {
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, y2); ctx.stroke();
  };
  const text = (t, x, y, align = "center") => {
    ctx.fillStyle = "#1f2b37"; ctx.font = "bold 15px Arial"; ctx.textAlign = align;
    ctx.fillText(t, x, y);
  };
  ctx.fillStyle = "#edf1f5"; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#d5e3ef"; ctx.fillRect(0, 126, w, 102);
  text("MAIN SCALE · 1 mm per division", 24, 28, "left");
  text("VERNIER · 20 divisions = 19 mm", 24, 151, "left");
  ctx.fillStyle = "#273340"; ctx.fillRect(0, 100, w, 2); ctx.fillRect(0, 210, w, 2);
  for (let n = Math.max(0, start); n <= start + 22; n++) {
    const x = 26 + (n - start) * px;
    line(x, n % 5 ? 78 : 66, 101, n % 5 ? 1.4 : 2.4, "#252e38");
    if (n % 5 === 0) text(String(n), x, 59);
  }
  for (let i = 0; i <= DIVISIONS; i++) {
    const x = 26 + (observed - start + i * (1 - LC)) * px;
    const hit = i === vc;
    line(x, hit ? 159 : (i % 5 ? 188 : 178), 211, hit ? 4 : 1.5, hit ? "#d62f40" : "#263545");
    if (i % 5 === 0) text(String(i), x, 235);
  }
  text(`LC = 0.05 mm · MSR = ${msr} mm · VC = ${vc}`, 24, h - 14, "left");
}

function setOpening(value) {
  opening = value;
  if (slider) slider.position.x = sliderHome + (value - EXPORT_OPENING) / 1000;
  $("jawSlider").value = String(value);
  $("jawValue").textContent = mm(value);
  refreshReading();
}

function showFields(hasObject) {
  $("objectFields").hidden = !hasObject;
  $("objectHint").hidden = hasObject;
  $("jawSlider").disabled = hasObject;
  $("removeButton").disabled = $("removeObjectButton").disabled = !hasObject;
}

function applyDimensions() {
  if (!object) return;
  const shape = SHAPES[shapeName];
  const sizes = shape.fields.map((_, i) => parseFloat($("dim" + "ABC"[i]).value));
  if (sizes.some((v) => !(v >= 1 && v <= MAX_MM))) return;
  object.geometry.dispose();
  object.geometry = shape.make(...sizes);
  object.rotation.set(shapeName === "wire" ? Math.PI / 2 : 0, 0, 0);
  object.geometry.computeBoundingBox();
  const size = object.geometry.boundingBox.getSize(new THREE.Vector3());
  const tall = shapeName === "wire" ? size.z : size.y;
  object.position.set(FIXED_FACE + sizes[0] / 2, Math.min(-43, -23 - tall / 2), -1.5);
  $("objectDimensionsSummary").textContent = shape.fields.map((n, i) => `${n}: ${sizes[i]} mm`).join(", ");
  setOpening(sizes[0]);
}

function removeObject() {
  if (!object) return;
  object.removeFromParent();
  object.geometry.dispose();
  object.material.dispose();
  object = shapeName = null;
  document.querySelectorAll("[data-shape]").forEach((b) => b.classList.remove("active"));
  showFields(false);
  setOpening(0);
}

function selectShape(name) {
  if (!slider) return;
  removeObject();
  shapeName = name;
  const fields = SHAPES[name].fields;
  ["A", "B", "C"].forEach((k, i) => {
    $("field" + k).hidden = i >= fields.length;
    if (i < fields.length) { $("label" + k).textContent = `${fields[i]} (mm)`; $("dim" + k).value = 20; }
  });
  object = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: COLORS[name], metalness: 0.25, roughness: 0.35 }));
  stand.add(object);
  document.querySelectorAll("[data-shape]").forEach((b) => b.classList.toggle("active", b.dataset.shape === name));
  showFields(true);
  applyDimensions();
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
  if (!stand) return;
  stand.updateMatrixWorld(true);
  homeDistance = frame(new THREE.Box3().setFromObject(beam), 1.04);
  controls.touches.ONE = THREE.TOUCH.ROTATE;
  movedByUser = false;
}

function jawsView() {
  if (!stand) return;
  const o = stand.position;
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

function addLines(root) {
  const meshes = [];
  root.traverse((node) => { if (node.isMesh) meshes.push(node); });
  const lineMaterial = new THREE.LineBasicMaterial({ color: 0x101214 });
  for (const mesh of meshes) {
    mesh.material.polygonOffset = true;
    mesh.material.polygonOffsetFactor = 1;
    mesh.material.polygonOffsetUnits = 1;
    const inMM = mesh.geometry.clone().scale(1000, 1000, 1000);
    const edges = new THREE.EdgesGeometry(inMM, 25).scale(0.001, 0.001, 0.001);
    mesh.add(new THREE.LineSegments(edges, lineMaterial));
    inMM.dispose();
  }
}

const draco = new DRACOLoader().setDecoderPath("https://cdn.jsdelivr.net/npm/three@0.184.0/examples/jsm/libs/draco/gltf/");
new GLTFLoader().setDRACOLoader(draco).load(MODEL_URL, (gltf) => {
  const model = gltf.scene;
  beam = model.getObjectByName("occurrence_of_Part_1");
  slider = model.getObjectByName("occurrence_of_Part_2");
  sliderHome = slider.position.x;
  if (SHOW_LINES) addLines(model);
  model.scale.setScalar(1000);
  stand = new THREE.Group();
  stand.add(model);
  scene.add(stand);
  setOpening(0);
  stand.updateMatrixWorld(true);
  stand.position.sub(new THREE.Box3().setFromObject(beam).getCenter(new THREE.Vector3()));
  fit();
}, undefined, (error) => console.error(error));

$("fitButton").addEventListener("click", fit);
$("jawsButton").addEventListener("click", jawsView);
$("zoomInButton").addEventListener("click", () => zoom(1 / BUTTON_ZOOM));
$("zoomOutButton").addEventListener("click", () => zoom(BUTTON_ZOOM));
$("scaleButton").addEventListener("click", () => { $("scaleInset").hidden = !$("scaleInset").hidden; drawScale(); });
$("closeInsetButton").addEventListener("click", () => { $("scaleInset").hidden = true; });
$("jawSlider").addEventListener("input", () => { if (slider && !object) setOpening(Number($("jawSlider").value)); });
$("closeJawsButton").addEventListener("click", () => { if (object) removeObject(); else if (slider) setOpening(0); });
$("removeButton").addEventListener("click", removeObject);
$("removeObjectButton").addEventListener("click", removeObject);
document.querySelectorAll("[data-shape]").forEach((b) => b.addEventListener("click", () => selectShape(b.dataset.shape)));
["dimA", "dimB", "dimC"].forEach((id) => $(id).addEventListener("input", applyDimensions));

function setPending(value) {
  pending = Math.round(Math.max(-5, Math.min(5, Math.round(value / LC) * LC)) * 100) / 100;
  $("zeroValue").textContent = mm(pending);
  $("zeroSlider").value = String(pending);
  $("zeroApplyStatus").textContent = `Pending: ${signed(pending)}. Tap Apply Zero Error to use it.`;
}
function applyZero() {
  zeroError = pending;
  refreshReading();
  $("zeroApplyStatus").textContent = `Applied: ${signed(zeroError)}.`;
}
$("zeroSlider").addEventListener("input", () => { setPending(Number($("zeroSlider").value)); $("zeroInput").value = pending.toFixed(2); });
$("zeroInput").addEventListener("input", () => { const v = parseFloat($("zeroInput").value); if (Number.isFinite(v)) setPending(v); });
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
