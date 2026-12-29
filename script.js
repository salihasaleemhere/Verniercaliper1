import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

/*
  Vernier Calliper Precision Lab
  Uses the original verniercaliper.glb model.
*/

const MODEL_URL = "./verniercaliper.glb";
const LEAST_COUNT = 0.05;
const MAX_OPENING_MM = 100;
const MODEL_UNITS_PER_MM = 0.001;
const SLIDER_AXIS = "x";
const SLIDER_DIRECTION = 1;

const $ = (id) => document.getElementById(id);
const viewer = $("viewer");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(35, 1, 0.0001, 100);
camera.position.set(0.165, -0.18, 0.72);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: false,
  powerPreference: "high-performance"
});

renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

viewer.appendChild(renderer.domElement);

// Environment reflections
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(
  new RoomEnvironment(),
  0.04
).texture;
pmrem.dispose();

// Lighting
scene.add(
  new THREE.HemisphereLight(
    0xeaf1fa,
    0x252c34,
    0.58
  )
);

const keyLight = new THREE.DirectionalLight(0xffffff, 1.65);
keyLight.position.set(-0.28, 0.42, 0.55);
keyLight.castShadow = true;
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0xb9c9dc, 0.62);
fillLight.position.set(0.42, -0.24, -0.38);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xffffff, 0.9);
rimLight.position.set(0.12, 0.28, -0.55);
scene.add(rimLight);

// Camera controls
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.075;
controls.enablePan = true;
controls.minDistance = 0.08;
controls.maxDistance = 2.5;
controls.target.set(0.165, -0.022, 0);

let caliperRoot = null;
let fixedAssembly = null;
let slidingAssembly = null;

let originalSliderPosition = 0;
let currentOpening = 0;
let selectedShape = null;
let measuringObject = null;
let zeroError = 0;
let modelReady = false;
let modelBaseBounds = null;
let sliderTravelSign = SLIDER_DIRECTION;

// Object material
const objectMaterial = new THREE.MeshStandardMaterial({
  color: 0x4c9cff,
  metalness: 0.12,
  roughness: 0.3
});

function setStatus(message, isError = false) {
  const el = $("status");

  if (!el) return;

  el.textContent = message;
  el.style.color = isError ? "#ff8585" : "#b8c2cc";
}

function updateSize() {
  const width = Math.max(1, viewer.clientWidth);
  const height = Math.max(1, viewer.clientHeight);

  camera.aspect = width / height;
  camera.updateProjectionMatrix();

  renderer.setSize(width, height, false);
}

new ResizeObserver(updateSize).observe(viewer);
updateSize();

function getWorldBounds(object) {
  object.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(object);
}

function findNamed(root, names) {
  let found = null;

  root.traverse((node) => {
    if (!found && names.includes(node.name)) {
      found = node;
    }
  });

  return found;
}

function fitCamera(padding = 1.35) {
  if (!caliperRoot) return;

  const bounds = getWorldBounds(caliperRoot);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());

  controls.target.copy(center);

  const largest = Math.max(
    size.x,
    size.y,
    size.z,
    0.08
  );

  const distance =
    (largest * padding) /
    (2 * Math.tan(
      THREE.MathUtils.degToRad(camera.fov / 2)
    ));

  camera.position.set(
    center.x,
    center.y - largest * 0.22,
    center.z + distance * 1.75
  );

  camera.near = Math.max(0.0001, distance / 100);
  camera.far = Math.max(10, distance * 100);

  camera.updateProjectionMatrix();
  controls.update();
}

// Move the sliding assembly
function moveSlider(mm) {
  if (!slidingAssembly) return;

  const safe = THREE.MathUtils.clamp(
    Number(mm) || 0,
    0,
    MAX_OPENING_MM
  );

  currentOpening = safe;

  const delta =
    safe * MODEL_UNITS_PER_MM * sliderTravelSign;

  slidingAssembly.position[SLIDER_AXIS] =
    originalSliderPosition + delta;

  slidingAssembly.updateMatrixWorld(true);

  $("jawSlider").value = String(safe);
  $("jawValue").textContent = `${safe.toFixed(2)} mm`;

  updateObjectPlacement();
  updateMeasurement();
}

// Shape settings
function getShapeConfig(type) {
  const configs = {
    sphere: {
      a: "Diameter (mm)",
      b: "—",
      c: "—",
      showB: false,
      showC: false
    },

    cube: {
      a: "Side length (mm)",
      b: "—",
      c: "—",
      showB: false,
      showC: false
    },

    cylinder: {
      a: "Diameter (mm)",
      b: "Height (mm)",
      c: "—",
      showB: true,
      showC: false
    },

    cuboid: {
      a: "Width (mm)",
      b: "Height (mm)",
      c: "Length (mm)",
      showB: true,
      showC: true
    },

    cone: {
      a: "Base diameter (mm)",
      b: "Height (mm)",
      c: "—",
      showB: true,
      showC: false
    },

    slab: {
      a: "Thickness (mm)",
      b: "Height (mm)",
      c: "Length (mm)",
      showB: true,
      showC: true
    },

    wire: {
      a: "Diameter (mm)",
      b: "—",
      c: "—",
      showB: false,
      showC: false
    }
  };

  return configs[type];
}

function dimensionsFromInputs() {
  const a = Math.max(0.1, Number($("dimA").value) || 20);
  const b = Math.max(0.1, Number($("dimB").value) || 20);
  const c = Math.max(0.1, Number($("dimC").value) || 20);

  if (selectedShape === "sphere") {
    return {
      width: a,
      height: a,
      depth: a,
      diameter: a
    };
  }

  if (selectedShape === "cube") {
    return {
      width: a,
      height: a,
      depth: a
    };
  }

  if (
    selectedShape === "cylinder" ||
    selectedShape === "cone"
  ) {
    return {
      width: a,
      height: b,
      depth: a,
      diameter: a
    };
  }

  if (selectedShape === "wire") {
    return {
      width: a,
      height: a,
      depth: a,
      diameter: a
    };
  }

  return {
    width: c,
    height: b,
    depth: a
  };
}

// Create measuring objects
function createObjectGeometry(d) {
  const scale = MODEL_UNITS_PER_MM;

  if (selectedShape === "sphere") {
    return new THREE.SphereGeometry(
      d.diameter * scale / 2,
      48,
      32
    );
  }

  if (selectedShape === "cube") {
    return new THREE.BoxGeometry(
      d.width * scale,
      d.height * scale,
      d.depth * scale
    );
  }

  if (selectedShape === "cylinder") {
    return new THREE.CylinderGeometry(
      d.width * scale / 2,
      d.width * scale / 2,
      d.height * scale,
      48
    );
  }

  if (selectedShape === "cone") {
    return new THREE.ConeGeometry(
      d.width * scale / 2,
      d.height * scale,
      48
    );
  }

  if (selectedShape === "wire") {
    return new THREE.CylinderGeometry(
      d.width * scale / 2,
      d.width * scale / 2,
      d.width * scale * 2,
      32
    );
  }

  return new THREE.BoxGeometry(
    d.width * scale,
    d.height * scale,
    d.depth * scale
  );
}

function getJawGapCenter() {
  if (!caliperRoot) {
    return new THREE.Vector3(0.1, -0.035, 0);
  }

  const bounds = getWorldBounds(caliperRoot);
  const center = bounds.getCenter(new THREE.Vector3());

  return new THREE.Vector3(
    center.x,
    bounds.min.y +
      (bounds.max.y - bounds.min.y) * 0.36,
    center.z
  );
}

function updateObjectPlacement() {
  if (!measuringObject || !caliperRoot) return;

  const d = dimensionsFromInputs();
  const center = getJawGapCenter();

  measuringObject.position.set(
    center.x,
    center.y,
    center.z + 0.004
  );

  measuringObject.rotation.set(0, 0, 0);

  $("objectDimensionsSummary").textContent =
    selectedShape === "sphere"
      ? `Sphere diameter: ${d.width.toFixed(2)} mm`
      : selectedShape === "cube"
        ? `Cube side: ${d.width.toFixed(2)} mm`
        : `${d.width.toFixed(2)} × ${d.height.toFixed(2)} × ${d.depth.toFixed(2)} mm`;

  $("measurementAnswer").textContent =
    `${d.width.toFixed(2)} mm`;

  $("removeButton").disabled = false;
  $("removeObjectButton").disabled = false;
}

function selectObject(type) {
  selectedShape = type;

  document.querySelectorAll("[data-shape]").forEach((button) => {
    button.classList.toggle(
      "active",
      button.dataset.shape === type
    );
  });

  const config = getShapeConfig(type);

  $("labelA").textContent = config.a;
  $("labelB").textContent = config.b;
  $("labelC").textContent = config.c;

  $("fieldB").hidden = !config.showB;
  $("fieldC").hidden = !config.showC;

  $("objectHint").hidden = true;
  $("objectFields").hidden = false;

  $("dimA").value = type === "wire" ? "2" : "20";
  $("dimB").value = "20";
  $("dimC").value = "20";

  if (measuringObject) {
    scene.remove(measuringObject);
    measuringObject.geometry.dispose();
    measuringObject = null;
  }

  measuringObject = new THREE.Mesh(
    createObjectGeometry(dimensionsFromInputs()),
    objectMaterial
  );

  measuringObject.castShadow = true;
  measuringObject.receiveShadow = true;

  scene.add(measuringObject);

  updateObjectPlacement();
  updateMeasurement();
}

function removeObject() {
  if (measuringObject) {
    scene.remove(measuringObject);
    measuringObject.geometry.dispose();
    measuringObject = null;
  }

  selectedShape = null;

  document.querySelectorAll("[data-shape]").forEach((button) => {
    button.classList.remove("active");
  });

  $("objectFields").hidden = true;
  $("objectHint").hidden = false;

  $("objectHint").textContent =
    "No object selected yet. Choose an object above, then enter its size here.";

  $("removeButton").disabled = true;
  $("removeObjectButton").disabled = true;

  $("objectDimensionsSummary").textContent =
    "Choose an object to begin.";

  updateMeasurement();
}

function getMainScaleReading(mm) {
  return Math.floor(Math.max(0, mm) / 1) * 1;
}

// Measurement calculations
function updateMeasurement() {
  const observed = selectedShape
    ? dimensionsFromInputs().width
    : currentOpening;

  const mainScale = Math.floor(observed);
  const fractional = Math.max(0, observed - mainScale);

  const division = Math.round(
    fractional / LEAST_COUNT
  );

  const contribution = division * LEAST_COUNT;
  const actualObserved = mainScale + contribution;
  const corrected = actualObserved - zeroError;

  $("msrValue").textContent = `${mainScale} mm`;
  $("vcValue").textContent = String(division);

  $("vernierContribution").textContent =
    `${contribution.toFixed(2)} mm`;

  $("observedValue").textContent =
    `${actualObserved.toFixed(2)} mm`;

  $("zeroErrorCalc").textContent =
    `${zeroError.toFixed(2)} mm`;

  $("zeroCorrection").textContent =
    `${(-zeroError).toFixed(2)} mm`;

  $("finalReading").innerHTML =
    `${corrected.toFixed(2)} <small>mm</small>`;

  $("roundingNote").textContent = selectedShape
    ? "Reading calculated from the selected object's width and the least count."
    : "Select an object to calculate a reading.";
}

// Zero error
function setZeroError(value, apply = false) {
  const safe = THREE.MathUtils.clamp(
    Number(value) || 0,
    -5,
    5
  );

  $("zeroSlider").value = String(safe);
  $("zeroInput").value = safe.toFixed(2);

  $("zeroValue").textContent =
    `${safe.toFixed(2)} mm`;

  if (apply) {
    zeroError = safe;

    $("zeroApplyStatus").textContent =
      `Zero error applied: ${safe.toFixed(2)} mm`;

    updateMeasurement();
  }
}

// Scale illustration
function makeScaleInset() {
  const canvas = $("scaleCanvas");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");

  const w = canvas.width;
  const h = canvas.height;

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = "#080a0d";
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = "#e5e9ee";
  ctx.fillStyle = "#e5e9ee";

  ctx.lineWidth = 2;
  ctx.font = "20px Arial";

  const start = 38;
  const step = 6.2;
  const baseY = 225;

  for (let i = 0; i <= 100; i++) {
    const x = start + i * step;

    const major = i % 10 === 0;
    const mid = i % 5 === 0;

    const len = major ? 72 : mid ? 49 : 29;

    ctx.beginPath();
    ctx.moveTo(x, baseY);
    ctx.lineTo(x, baseY - len);
    ctx.stroke();

    if (major) {
      ctx.fillText(String(i), x - 9, baseY - 82);
    }
  }

  ctx.fillStyle = "#dfe5ec";

  ctx.fillRect(
    start + currentOpening / LEAST_COUNT * step / 20,
    240,
    620,
    3
  );
}

function showScaleInset(show) {
  $("scaleInset").hidden = !show;

  if (show) {
    makeScaleInset();
  }
}

function setJawView() {
  if (!caliperRoot) return;

  const b = getWorldBounds(caliperRoot);
  const center = b.getCenter(new THREE.Vector3());
  const size = b.getSize(new THREE.Vector3());

  controls.target.copy(center);

  camera.position.set(
    center.x,
    center.y - size.y * 0.08,
    center.z + Math.max(size.x, size.y) * 2.6
  );

  controls.update();
}

// Connect website controls
function bindUI() {
  $("jawSlider").max = String(MAX_OPENING_MM);

  $("jawSlider").addEventListener("input", (event) => {
    moveSlider(Number(event.target.value));
  });

  $("closeJawsButton").addEventListener("click", () => {
    moveSlider(0);
  });

  $("openJawsButton")?.addEventListener("click", () => {
    moveSlider(MAX_OPENING_MM);
  });

  $("removeButton").addEventListener("click", removeObject);
  $("removeObjectButton").addEventListener("click", removeObject);

  document.querySelectorAll("[data-shape]").forEach((button) => {
    button.addEventListener("click", () => {
      selectObject(button.dataset.shape);
    });
  });

  ["dimA", "dimB", "dimC"].forEach((id) => {
    $(id).addEventListener("input", () => {
      if (!selectedShape || !measuringObject) return;

      const oldGeometry = measuringObject.geometry;

      measuringObject.geometry =
        createObjectGeometry(dimensionsFromInputs());

      oldGeometry.dispose();

      updateObjectPlacement();
      updateMeasurement();
    });
  });

  $("zeroSlider").addEventListener("input", (event) => {
    setZeroError(event.target.value);
  });

  $("zeroInput").addEventListener("input", (event) => {
    setZeroError(event.target.value);
  });

  $("applyZeroButton").addEventListener("click", () => {
    setZeroError($("zeroInput").value, true);
  });

  $("zeroResetButton").addEventListener("click", () => {
    setZeroError(0, true);
  });

  $("fitButton").addEventListener("click", () => {
    fitCamera();
  });

  $("jawsButton").addEventListener("click", setJawView);

  $("zoomInButton").addEventListener("click", () => {
    camera.position
      .sub(controls.target)
      .multiplyScalar(0.82)
      .add(controls.target);
  });

  $("zoomOutButton").addEventListener("click", () => {
    camera.position
      .sub(controls.target)
      .multiplyScalar(1.22)
      .add(controls.target);
  });

  $("scaleButton").addEventListener("click", () => {
    showScaleInset($("scaleInset").hidden);
  });

  $("closeInsetButton").addEventListener("click", () => {
    showScaleInset(false);
  });
}

// Load and prepare the caliper model
function prepareModel(gltf) {
  caliperRoot = gltf.scene;
  scene.add(caliperRoot);

  // Silver metal material
  const silverCaliperMaterial =
    new THREE.MeshStandardMaterial({
      color: 0x929ba5,
      metalness: 0.96,
      roughness: 0.19,
      envMapIntensity: 1.55,
      side: THREE.DoubleSide
    });

  caliperRoot.traverse((node) => {
    if (node.isMesh) {
      node.castShadow = true;
      node.receiveShadow = true;
      node.material = silverCaliperMaterial;
    }
  });

  // Find the complete moving slider assembly.
  slidingAssembly = findNamed(
    caliperRoot,
    [
      "occurrence of Part 2",
      "Occurrence of Part 2"
    ]
  );

  // Find the fixed assembly.
  fixedAssembly = findNamed(
    caliperRoot,
    [
      "occurrence of Part 1",
      "Occurrence of Part 1"
    ]
  );

  // Fallback if the occurrence names are different.
  if (!slidingAssembly) {
    slidingAssembly = findNamed(
      caliperRoot,
      ["Part 2", "Part2"]
    );
  }

  if (!fixedAssembly) {
    fixedAssembly = findNamed(
      caliperRoot,
      ["Part 1", "Part1"]
    );
  }

  // Final fallback for renamed exports.
  if (!fixedAssembly || !slidingAssembly) {
    const meshNodes = [];

    caliperRoot.traverse((node) => {
      if (
        node.isMesh ||
        (
          node.children &&
          node.children.some((child) => child.isMesh)
        )
      ) {
        if (!meshNodes.includes(node)) {
          meshNodes.push(node);
        }
      }
    });

    if (!slidingAssembly) {
      slidingAssembly = meshNodes[0] || null;
    }

    if (!fixedAssembly) {
      fixedAssembly = meshNodes[1] || null;
    }
  }

  if (!slidingAssembly) {
    setStatus(
      "Model loaded, but the sliding assembly could not be identified.",
      true
    );

    return;
  }

  originalSliderPosition =
    slidingAssembly.position[SLIDER_AXIS];

  modelBaseBounds = getWorldBounds(caliperRoot);

  modelReady = true;

  setStatus(
    "Caliper loaded. The complete slider assembly moves together."
  );

  moveSlider(0);
  fitCamera(1.45);
}

bindUI();

setZeroError(0);
updateMeasurement();

// Load the GLB file
const loader = new GLTFLoader();

loader.load(
  MODEL_URL,

  prepareModel,

  undefined,

  (error) => {
    console.error(
      "Could not load the Vernier calliper GLB:",
      error
    );

    setStatus(
      "Could not load verniercaliper.glb. Keep it beside index.html and script.js.",
      true
    );
  }
);

// Animation loop
function animate() {
  requestAnimationFrame(animate);

  controls.update();
  renderer.render(scene, camera);
}

animate();
