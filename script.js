import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const MM = 0.001;              // model is in metres
const MAX = 150;               // full opening, mm
const FIXED_FACE = 0.013763;   // inner face of the fixed jaw
const MOVING_FACE = 0.046287;  // inner face of the sliding jaw as exported
const ZERO_X = 0.016584;       // main scale zero

const $ = (id) => document.getElementById(id);
const viewer = $("viewer");
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
const camera = new THREE.PerspectiveCamera(35, 1, 0.001, 20);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.82;
viewer.appendChild(renderer.domElement);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const light = new THREE.DirectionalLight(0xffffff, 0.6);
light.position.set(-0.2, 0.3, 0.5);
scene.add(light);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

let slider = null, closedX = 0, opening = 0, zeroError = 0;
let shape = null, object = null, vernier = null;

/* ---------- scales ---------- */
// Draws a strip whose lines and numbers are placed in real millimetres.
function makeStrip(fromMm, toMm, heightMm, draw, plate) {
  const k = 20; // pixels per mm
  const c = document.createElement("canvas");
  c.width = (toMm - fromMm) * k;
  c.height = heightMm * k;
  const g = c.getContext("2d");
  if (plate) { // only the vernier has its own plate
    g.fillStyle = "#eceef0";
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = "#222";
    g.lineWidth = 4;
    g.strokeRect(2, 2, c.width - 4, c.height - 4);
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  const line = (mm, y1, y2, color = "#000") => {
    g.fillStyle = color;
    g.fillRect((mm - fromMm) * k - 2.5, y1 * k, 5, (y2 - y1) * k);
  };
  const text = (s, mm, y, size) => {
    g.fillStyle = "#000";
    g.font = `bold ${size * k}px Arial`;
    g.fillText(s, (mm - fromMm) * k, y * k);
  };
  draw(line, text);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry((toMm - fromMm) * MM, heightMm * MM),
    new THREE.MeshBasicMaterial({ map, toneMapped: false, transparent: true, depthWrite: false })
  );
  // place so the strip's local x = 0 is the scale zero
  mesh.geometry.translate(((fromMm + toMm) / 2) * MM, 0, 0);
  return mesh;
}

function addMainScale() {
  // ticks and numbers printed low on the beam
  const main = makeStrip(-4, 170, 11, (line, text) => {
    for (let i = 0; i <= 168; i++) {
      const len = i % 10 === 0 ? 5 : i % 5 === 0 ? 4 : 3;
      line(i, 11 - len, 11, "#111");
      if (i % 10 === 0 && i <= 150) text(String(i), i, 3.2, 3.6);
    }
  });
  main.position.set(ZERO_X, -0.0125, 0.0023); // ticks end at y = -18 mm
  scene.add(main);
}

// The vernier line that lines up with a main scale line
function reading() {
  const units = Math.round((opening + zeroError) / 0.05);
  const main = Math.floor(units / 20);
  return { main, div: units - main * 20, value: units * 0.05 };
}

// Front of the slider, spanning the same width as the moving jaw
let sliderFace = null;
function addSliderFace() {
  const left = FIXED_FACE - ZERO_X, width = 0.030;
  const c = document.createElement("canvas");
  c.width = 256; c.height = 64;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 256, 64);
  ["#b4b8bd", "#eef0f2", "#c3c7cb", "#dfe2e5", "#a9adb2"].forEach((col, i) => grad.addColorStop(i / 4, col));
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 64);
  const silver = new THREE.CanvasTexture(c);
  silver.colorSpace = THREE.SRGBColorSpace;
  const plate = (yTop, yBottom, z, color, opacity, map = null) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(width, yTop - yBottom),
      new THREE.MeshBasicMaterial({ color, opacity, map, transparent: true, depthWrite: false, toneMapped: false })
    );
    m.position.set(left + width / 2, (yTop + yBottom) / 2, z);
    sliderFace.add(m);
    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(m.geometry),
      new THREE.LineBasicMaterial({ color: 0x33373b })
    );
    edge.position.copy(m.position);
    sliderFace.add(edge);
  };
  sliderFace = new THREE.Group();
  plate(0.0005, -0.018, 0.00232, 0x50565c, 0.14);  // see-through part over the beam
  plate(-0.018, -0.0262, 0.00236, 0xffffff, 1, silver);    // solid lip carrying the vernier
  scene.add(sliderFace);
}

function drawVernier() {
  if (vernier) return;
  // 20 divisions over 19 mm gives a least count of 0.05 mm
  vernier = makeStrip(-3, 23, 8, (line, text) => {
    for (let i = 0; i <= 20; i++) {
      line(i * 0.95, 0, i % 2 === 0 ? 3.8 : 2.6, "#111");
      if (i % 2 === 0) text(String(i / 2), i * 0.95, 5.6, 1.8);
    }
  });
  vernier.position.set(0, -0.022, 0.0025); // top edge meets the main ticks
  scene.add(vernier);
}

/* ---------- objects ---------- */
const FIELDS = {
  sphere: ["Diameter (mm)"],
  cube: ["Side length (mm)"],
  cylinder: ["Diameter (mm)", "Height (mm)"],
  cuboid: ["Width (mm)", "Height (mm)", "Length (mm)"],
  cone: ["Base diameter (mm)", "Height (mm)"],
  slab: ["Thickness (mm)", "Height (mm)", "Length (mm)"],
  wire: ["Diameter (mm)"]
};

const num = (id) => THREE.MathUtils.clamp(Number($(id).value) || 1, 0.1, MAX);

function buildObject() {
  if (object) { scene.remove(object); object.geometry.dispose(); object = null; }
  if (!shape) return;
  const a = num("dimA") * MM, b = num("dimB") * MM, c = num("dimC") * MM;
  let geo, height = a;
  if (shape === "sphere") geo = new THREE.SphereGeometry(a / 2, 48, 32);
  else if (shape === "cube") geo = new THREE.BoxGeometry(a, a, a);
  else if (shape === "cylinder") { height = b; geo = new THREE.CylinderGeometry(a / 2, a / 2, b, 48); }
  else if (shape === "cone") { height = b; geo = new THREE.ConeGeometry(a / 2, b, 48); }
  else if (shape === "wire") { height = 0.045; geo = new THREE.CylinderGeometry(a / 2, a / 2, height, 24); }
  else { height = b; geo = new THREE.BoxGeometry(a, b, c); }

  object = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    color: shape === "slab" ? 0xe0313a : 0x2f8cff, roughness: 0.35, metalness: 0.15
  }));
  if (shape === "cone") object.rotation.z = Math.PI; // wide base sits in the jaws
  // touches the fixed jaw, top just under the beam
  object.position.set(FIXED_FACE + a / 2, -0.026 - height / 2, 0);
  scene.add(object);
  $("objectDimensionsSummary").textContent =
    `Held in the jaws. Measured size: ${num("dimA").toFixed(2)} mm`;
  $("measurementAnswer").textContent = `${num("dimA").toFixed(2)} mm`;
}

function selectObject(type) {
  shape = type;
  document.querySelectorAll("[data-shape]").forEach((b) =>
    b.classList.toggle("active", b.dataset.shape === type));
  ["A", "B", "C"].forEach((k, i) => {
    $("field" + k).hidden = !FIELDS[type][i];
    $("label" + k).textContent = FIELDS[type][i] || "";
  });
  $("dimA").value = type === "wire" ? 2 : 20;
  $("dimB").value = $("dimC").value = 20;
  $("objectHint").hidden = true;
  $("objectFields").hidden = false;
  $("removeButton").disabled = $("removeObjectButton").disabled = false;
  buildObject();
  moveSlider(num("dimA")); // jaws close onto the object
}

function removeObject() {
  shape = null;
  buildObject();
  document.querySelectorAll("[data-shape]").forEach((b) => b.classList.remove("active"));
  $("objectFields").hidden = true;
  $("objectHint").hidden = false;
  $("removeButton").disabled = $("removeObjectButton").disabled = true;
  moveSlider(opening);
}

/* ---------- movement and reading ---------- */
function moveSlider(mm) {
  const min = shape ? num("dimA") : 0; // jaws cannot pass through the object
  opening = THREE.MathUtils.clamp(Number(mm) || 0, min, MAX);
  if (slider) slider.position.x = closedX + opening * MM;
  $("jawSlider").value = opening;
  $("jawValue").textContent = `${opening.toFixed(2)} mm`;
  $("status").textContent = shape
    ? (opening - min < 0.001 ? "Jaws are gripping the object." : "Jaws are open around the object. Close them to measure.")
    : opening === 0 ? "Jaws fully closed." : opening === MAX ? "Jaws fully open." : "Jaws partly open.";
  update();
}

function update() {
  drawVernier();
  if (sliderFace) sliderFace.position.x = ZERO_X + opening * MM;
  if (vernier) vernier.position.x = ZERO_X + (opening + zeroError) * MM;
  const { main, div, value } = reading();
  const set = (id, t) => ($(id).textContent = t);
  set("msrValue", `${main} mm`);
  set("vcValue", div);
  set("vernierContribution", `${(div * 0.05).toFixed(2)} mm`);
  set("observedValue", `${value.toFixed(2)} mm`);
  set("zeroErrorCalc", `${zeroError.toFixed(2)} mm`);
  set("zeroCorrection", `${(0 - zeroError).toFixed(2)} mm`);
  $("finalReading").innerHTML = `${(value - zeroError).toFixed(2)} <small>mm</small>`;
  set("roundingNote", "Reading taken from the current jaw position.");
  if (!$("scaleInset").hidden) drawInset();
}

function drawInset() {
  const c = $("scaleCanvas"), g = c.getContext("2d");
  const { main, div } = reading();
  const start = opening + zeroError - 2, k = c.width / 23;
  const line = (mm, y1, y2, color) => {
    g.fillStyle = color;
    g.fillRect((mm - start) * k - 1.5, y1, 3, y2 - y1);
  };
  g.fillStyle = "#e4e7ea";
  g.fillRect(0, 0, c.width, c.height);
  g.textAlign = "center";
  g.font = "bold 24px Arial";
  for (let i = Math.floor(start); i <= start + 23; i++) {
    line(i, i % 10 === 0 ? 60 : i % 5 === 0 ? 80 : 100, 150, "#000");
    if (i % 5 === 0) { g.fillStyle = "#000"; g.fillText(i, (i - start) * k, 48); }
  }
  for (let i = 0; i <= 20; i++) {
    const x = opening + zeroError + i * 0.95;
    line(x, 150, i % 2 ? 190 : 215, "#000");
    if (i % 2 === 0) { g.fillStyle = "#000"; g.fillText(i / 2, (x - start) * k, 245); }
  }
  g.fillStyle = "#111";
  g.fillText(`${main} + ${div} × 0.05 mm`, c.width / 2, 285);
}

function setZero(v, apply) {
  const safe = THREE.MathUtils.clamp(Number(v) || 0, -5, 5);
  $("zeroSlider").value = safe;
  if (document.activeElement !== $("zeroInput")) $("zeroInput").value = safe.toFixed(2);
  $("zeroValue").textContent = `${safe.toFixed(2)} mm`;
  if (!apply) return;
  zeroError = Math.round(safe / 0.05) * 0.05;
  $("zeroApplyStatus").textContent = `Zero error applied: ${zeroError.toFixed(2)} mm`;
  update();
}

/* ---------- camera ---------- */
function look(x, y, widthMm, heightMm) {
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const d = Math.max(widthMm * MM / (2 * t * camera.aspect), heightMm * MM / (2 * t));
  controls.target.set(x, y, 0);
  camera.position.set(x, y, d);
  controls.update();
}
const fullView = () => look(0.098, -0.022, 215, 110);
const jawView = () => look(FIXED_FACE + opening * MM / 2 + 0.008, -0.025, Math.max(70, opening + 50), 85);
const zoom = (f) => camera.position.sub(controls.target).multiplyScalar(f).add(controls.target);

new ResizeObserver(() => {
  const w = viewer.clientWidth || 1, h = viewer.clientHeight || 1;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  fullView();
}).observe(viewer);

/* ---------- controls ---------- */
const on = (id, type, fn) => $(id).addEventListener(type, fn);
$("jawSlider").max = MAX;
document.querySelector("#jawPanel .range-labels span:last-child").textContent = `${MAX} mm`;
["dimA", "dimB", "dimC"].forEach((id) => ($(id).max = MAX));
on("jawSlider", "input", (e) => moveSlider(e.target.value));
on("closeJawsButton", "click", () => moveSlider(0));
on("openJawsButton", "click", () => moveSlider(MAX));
on("removeButton", "click", removeObject);
on("removeObjectButton", "click", removeObject);
document.querySelectorAll("[data-shape]").forEach((b) =>
  b.addEventListener("click", () => selectObject(b.dataset.shape)));
["dimA", "dimB", "dimC"].forEach((id) => on(id, "input", () => {
  buildObject();
  if (id === "dimA") moveSlider(num("dimA"));
}));
on("zeroSlider", "input", (e) => setZero(e.target.value));
on("zeroInput", "input", (e) => setZero(e.target.value));
on("applyZeroButton", "click", () => setZero($("zeroInput").value, true));
on("zeroResetButton", "click", () => setZero(0, true));
on("fitButton", "click", fullView);
on("jawsButton", "click", jawView);
on("zoomInButton", "click", () => zoom(0.82));
on("zoomOutButton", "click", () => zoom(1.22));
on("scaleButton", "click", () => { $("scaleInset").hidden = !$("scaleInset").hidden; update(); });
on("closeInsetButton", "click", () => ($("scaleInset").hidden = true));

// show the jaw slider straight away
$("jawPanel").querySelector('.panel-toggle[aria-expanded="false"]')?.click();

/* ---------- model ---------- */
new GLTFLoader().load("./verniercaliper.glb", (gltf) => {
  const root = gltf.scene;
  root.rotation.x = -Math.PI / 2; // face the scale to the front, jaws down
  // platinum silver: soft light bands, fine brushed grain, darker side faces
  const steel = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
  steel.onBeforeCompile = (shader) => {
    shader.vertexShader = "varying vec3 vW;\n" + shader.vertexShader.replace(
      "#include <project_vertex>",
      "#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = "varying vec3 vW;\n" + shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
      float grain = fract(sin(floor(vW.y * 4000.0) * 91.7) * 43758.5);
      float band = 0.5 + 0.5 * sin(vW.x * 70.0 + vW.y * 110.0);
      float glint = pow(0.5 + 0.5 * sin(vW.x * 160.0 + vW.y * 120.0 + 1.0), 6.0);
      vec3 silver = mix(vec3(0.36, 0.38, 0.42), vec3(0.66, 0.68, 0.71), band) + 0.14 * glint;
      diffuseColor.rgb = silver * (0.45 + 0.55 * abs(n.z)) * (0.96 + 0.08 * grain);`);
  };
  root.traverse((n) => {
    if (n.isMesh) n.material = steel;
    // the loader turns spaces in names into underscores
    if (!slider && /part[ _]?2/i.test(n.name)) slider = n;
  });
  scene.add(root);
  if (!slider) { $("status").textContent = "Sliding jaw not found in the model."; return; }
  closedX = slider.position.x - (MOVING_FACE - FIXED_FACE);
  addMainScale();
  addSliderFace();
  moveSlider(opening);
  fullView();
}, undefined, () => {
  $("status").textContent = "Could not load verniercaliper.glb. Keep it beside index.html and run a local server.";
});

update();
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
