import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const MM = 0.001;
const MAX = 5.63904 * 25.4;
const FIXED_FACE = 0.013763;
const MOVING_FACE = 0.046287;
const ZERO_X = 0.016584;

const ZERO_LIMIT = 5;
const snap = (v) => Math.round(v / 0.05) * 0.05;
const $ = (id) => document.getElementById(id);
const viewer = $("viewer");

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.001, 20);
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: true
});

renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
viewer.appendChild(renderer.domElement);

// Studio reflections for a stainless steel look.
scene.background = null;

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
pmrem.dispose();

scene.add(new THREE.AmbientLight(0xffffff, 0.2));

const softLight = new THREE.DirectionalLight(0xffffff, 0.4);
softLight.position.set(-0.5, 0.8, 1);
scene.add(softLight);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

let slider = null;
let closedX = 0;
let opening = 0;
let zeroError = 0;

let shape = null;
let object = null;

/* ---------- stainless steel finish ---------- */

const steel = new THREE.MeshStandardMaterial({
  color: 0xb6babf,
  metalness: 0.9,
  roughness: 0.34,
  side: THREE.DoubleSide
});

// Slightly darker, so objects stand out from the jaws.
const objectSteel = new THREE.MeshStandardMaterial({
  color: 0x8e99a5,
  metalness: 0.85,
  roughness: 0.22,
  side: THREE.DoubleSide
});

/* ---------- scales ---------- */

function makeStrip(fromMm, toMm, heightMm, draw, plate, k = 20) {
  const c = document.createElement("canvas");
  c.width = (toMm - fromMm) * k;
  c.height = heightMm * k;

  const g = c.getContext("2d");

  if (plate) {
    g.fillStyle = "#e8eaec";
    g.fillRect(0, 0, c.width, c.height);
  }

  g.textAlign = "center";
  g.textBaseline = "middle";

  const line = (mm, y1, y2, color = "#000") => {
    g.fillStyle = color;
    g.fillRect(
      (mm - fromMm) * k - 2,
      y1 * k,
      4,
      (y2 - y1) * k
    );
  };

  const text = (s, mm, y, size) => {
    g.fillStyle = "#000";
    g.font = `600 ${size * k}px Arial`;
    g.fillText(s, (mm - fromMm) * k, y * k);
  };

  draw(line, text);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(
      (toMm - fromMm) * MM,
      heightMm * MM
    ),
    new THREE.MeshBasicMaterial({
      map,
      toneMapped: false,
      transparent: true,
      depthWrite: false
    })
  );

  mesh.geometry.translate(
    ((fromMm + toMm) / 2) * MM,
    0,
    0
  );

  return mesh;
}

let main = null;

const clip = [
  new THREE.Plane(new THREE.Vector3(1, 0, 0), 0),
  new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0)
];

renderer.localClippingEnabled = true;

function placeMainScale() {
  const zero = ZERO_X - zeroError * MM;

  if (main) {
    main.position.x = zero;
  }

  if (negativeTicks) {
    negativeTicks.visible = zeroError < 0;
  }

  clip[0].constant =
    -(zeroError < 0 ? 0.001 : Math.max(0.001, zero - 0.0025));

  clip[1].constant =
    Math.min(
      0.187,
      zero + (Math.max(150, MAX + zeroError) + 16) * MM
    );
}

let negativeTicks = null;

function makeTicks(from, to) {
  const vertices = [];
  const half = 0.08; // half the line width in mm

  for (let i = from; i <= to; i++) {
    const length = i % 10 === 0 ? 5 : i % 5 === 0 ? 4 : 3;
    const x1 = (i - half) * MM;
    const x2 = (i + half) * MM;
    const y1 = -5.5 * MM;
    const y2 = (-5.5 + length) * MM;

    vertices.push(
      x1, y1, 0, x2, y1, 0, x2, y2, 0,
      x1, y1, 0, x2, y2, 0, x1, y2, 0
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));

  return new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      side: THREE.DoubleSide,
      clippingPlanes: clip
    })
  );
}

function addMainScale() {
  main = makeStrip(-54, 204, 11, (line, text) => {
    for (let i = 0; i <= 200; i += 10) {
      if (i !== 160) {
        text(String(i), i, 3.2, 3.6);
      }
    }

    text("mm", 160, 3.2, 3);
  }, false, 15);

  main.material.clippingPlanes = clip;

  main.add(makeTicks(0, 200));
  negativeTicks = makeTicks(-5, -1); // only for a negative zero error
  main.add(negativeTicks);
  main.position.set(ZERO_X, -0.0125, 0.00006);
  scene.add(main);
}

function reading() {
  const units = Math.round((opening + zeroError) / 0.05);
  const mainReading = Math.floor(units / 20);

  return {
    main: mainReading,
    div: units - mainReading * 20,
    value: units * 0.05
  };
}

/* ---------- details taken from the model itself ---------- */

const engraveMaterial = new THREE.MeshBasicMaterial({
  color: 0x151719,
  side: THREE.DoubleSide
});

function addBox(parent, sx, sy, sz, x, y, z) {
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(sx * MM, sy * MM, sz * MM),
    engraveMaterial
  );
  box.position.set(x * MM, y * MM, z * MM);
  parent.add(box);
  return box;
}

// Coordinates below are the model's own (mm): x along the beam,
// y front (-) to back, z down (-) to up.
function detailSlider() {
  const meshes = [];
  slider.traverse((n) => {
    if (n.isMesh) meshes.push(n);
  });

  const digitParts = [];

  for (const mesh of meshes) {
    mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox;
    const x1 = min.x / MM, x2 = max.x / MM;
    const y1 = min.y / MM, y2 = max.y / MM;
    const z1 = min.z / MM, z2 = max.z / MM;
    const parent = mesh.parent;

    // Vernier numbers already in the model: make them dark.
    if (x1 > 157 && x2 < 187 && z1 > -21.6 && z2 < -20.3 && y2 < -0.8) {
      mesh.material = engraveMaterial;
      digitParts.push(mesh);
    }

    // Locking screw head: swap the smooth side for a grooved one.
    if (x1 > 166.8 && x2 < 170.6 && z1 > 4.3 && z2 - z1 > 2.5) {
      mesh.visible = false;
      if (!parent.userData.knob) {
        parent.userData.knob = true;
        addKnob(parent);
      }
    }

    // Thumb grip: fine grooves like the locking screw.
    if (x1 > 178.5 && x2 < 186.1 && z1 < -25.4 && z2 < -24.3 && y2 - y1 > 2) {
      mesh.visible = false;
      addThumbGrip(parent, mesh.geometry, y1, y2);
    }
  }

  // The centres of 0, 4, 6, 8 and 9 lie inside a digit: keep them silver.
  for (const inner of digitParts) {
    const a = inner.geometry.boundingBox;

    const enclosed = digitParts.some((outer) => {
      const b = outer.geometry.boundingBox;
      return outer !== inner &&
        a.min.x > b.min.x && a.max.x < b.max.x &&
        a.min.z > b.min.z && a.max.z < b.max.z;
    });

    if (enclosed) inner.material = steel;
  }

  addUnitLabel(slider.children[0] || slider);

  // Vernier lines on the sloped face, 0.95 mm apart.
  const slope = Math.atan(1.57 / 5.2);

  for (let i = 0; i <= 20; i++) {
    const length = i % 2 === 0 ? 2.25 : 1.65;
    const z = -17.95 - length / 2;
    const y = -1.57 * (-17.51 - z) / 5.2 - 0.02;

    const tick = addBox(
      slider.children[0] || slider,
      0.13, 0.02, length / Math.cos(slope),
      159.805 + i * 0.95, y, z
    );
    tick.rotation.x = -slope; // lies flat on the slope
  }
}

// "0.05 mm" after the 10, a little above the middle of the strip.
function addUnitLabel(parent) {
  const c = document.createElement("canvas");
  c.width = 480;
  c.height = 128;

  const g = c.getContext("2d");
  g.fillStyle = "#151719";
  g.font = "600 100px Arial";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("0.05 mm", 240, 66, 470);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(5.4 * MM, 1.44 * MM),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false })
  );

  const z = -19.4;
  const y = -1.57 * (-17.51 - z) / 5.2 - 0.04;

  label.position.set(183.7 * MM, y * MM, z * MM);
  label.rotation.x = Math.PI / 2 - Math.atan(1.57 / 5.2);
  parent.add(label);
}

function addKnob(parent) {
  const geo = new THREE.CylinderGeometry(1.8 * MM, 1.8 * MM, 3.03 * MM, 192, 1, true);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const angle = Math.atan2(pos.getZ(i), pos.getX(i));
    const depth = Math.sin(angle * 32) > 0.2 ? 0.86 : 1;
    pos.setX(i, pos.getX(i) * depth);
    pos.setZ(i, pos.getZ(i) * depth);
  }

  geo.computeVertexNormals();
  geo.rotateX(Math.PI / 2);

  const material = steel.clone();
  material.flatShading = true;

  const knob = new THREE.Mesh(geo, material);
  knob.position.set(168.68 * MM, 0.94 * MM, 5.935 * MM);
  parent.add(knob);
}

function addThumbGrip(parent, geometry, y1, y2) {
  const pos = geometry.attributes.position;
  const edge = [];

  for (let i = 0; i < pos.count; i++) {
    edge.push([pos.getX(i) / MM, pos.getZ(i) / MM]);
  }

  edge.sort((a, b) => a[0] - b[0]);

  const first = edge[0][0];
  const last = edge[edge.length - 1][0];
  const points = [];

  const heightAt = (x) => {
    const j = Math.max(1, edge.findIndex((p) => p[0] >= x));
    const [ax, az] = edge[j - 1];
    const [bx, bz] = edge[j];
    return az + (bz - az) * ((x - ax) / (bx - ax || 1));
  };

  for (let x = first; x < last; x += 0.045) {
    const raised = Math.sin((x / 0.36) * Math.PI * 2) > 0.2;
    points.push([x, y1, heightAt(x) + (raised ? 0 : 0.06)]);
  }

  const vertices = [];
  const quad = (a, b, c, d) =>
    [a, b, c, a, c, d].forEach((v) =>
      vertices.push(v[0] * MM, v[1] * MM, v[2] * MM)
    );

  for (let i = 1; i < points.length; i++) {
    const [ax, ay, az] = points[i - 1];
    const [bx, by, bz] = points[i];

    // curved underside only, hidden behind the front face
    quad([ax, y2, az], [bx, y2, bz], [bx, by, bz], [ax, ay, az]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();

  const material = steel.clone();
  material.flatShading = true;

  parent.add(new THREE.Mesh(geo, material));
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

const DEFAULTS = {
  sphere: [20],
  cube: [20],
  cylinder: [18, 32],
  cuboid: [34, 16, 24],
  cone: [24, 30],
  slab: [8, 46, 60],
  wire: [2]
};

const num = (id) =>
  THREE.MathUtils.clamp(
    Number($(id).value) || 1,
    0.1,
    MAX
  );

function buildObject() {
  if (object) {
    scene.remove(object);
    object.geometry.dispose();
    object = null;
  }

  if (!shape) return;

  const a = num("dimA") * MM;
  const b = num("dimB") * MM;
  const c = num("dimC") * MM;

  let geo;
  let height = a;

  if (shape === "sphere") {
    geo = new THREE.SphereGeometry(a / 2, 48, 32);
  } else if (shape === "cube") {
    geo = new THREE.BoxGeometry(a, a, a, 12, 12, 12);
  } else if (shape === "cylinder") {
    height = b;
    geo = new THREE.CylinderGeometry(a / 2, a / 2, b, 48, 16);
  } else if (shape === "cone") {
    height = b;
    geo = new THREE.ConeGeometry(a / 2, b, 48, 16);
  } else if (shape === "wire") {
    height = 0.045;
    geo = new THREE.CylinderGeometry(a / 2, a / 2, height, 24);
  } else {
    height = b;
    geo = new THREE.BoxGeometry(a, b, c, 12, 12, 12);
  }

  if (geo.type === "BoxGeometry") {
    const { width, height: h, depth } = geo.parameters;
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const n = new THREE.Vector3();

    for (let i = 0; i < pos.count; i++) {
      n.set(pos.getX(i) / width, pos.getY(i) / h, pos.getZ(i) / depth)
        .multiplyScalar(1.4)
        .add(new THREE.Vector3().fromBufferAttribute(nor, i))
        .normalize();
      nor.setXYZ(i, n.x, n.y, n.z);
    }
  }

  object = new THREE.Mesh(geo, objectSteel);

  if (shape === "cone") {
    object.rotation.z = Math.PI;
  }

  object.rotation.x = 0.5;

  object.position.set(
    FIXED_FACE + a / 2,
    -0.028 - height / 2 -
      (shape === "cuboid" || shape === "slab" ? c * 0.2 : 0),
    0.002
  );

  if (shape === "cone") {
    const jawMiddle = -0.040; // lower this number to move the cone down
    object.position.y = jawMiddle - (b / 2) * Math.cos(0.5);
    object.position.z = 0.002 - (b / 2) * Math.sin(0.5);
  }

  scene.add(object);

  $("objectDimensionsSummary").textContent =
    `Held in the jaws. Measured size: ${num("dimA").toFixed(2)} mm`;

  $("measurementAnswer").textContent =
    `${num("dimA").toFixed(2)} mm`;
}

function selectObject(type) {
  shape = type;

  document.querySelectorAll("[data-shape]").forEach((b) =>
    b.classList.toggle("active", b.dataset.shape === type)
  );

  ["A", "B", "C"].forEach((k, i) => {
    $("field" + k).hidden = !FIELDS[type][i];
    $("label" + k).textContent = FIELDS[type][i] || "";
  });

  ["dimA", "dimB", "dimC"].forEach((id, i) => {
    $(id).value = DEFAULTS[type][i] || 20;
  });

  $("objectHint").hidden = true;
  $("objectFields").hidden = false;

  $("removeButton").disabled =
    $("removeObjectButton").disabled = false;

  $("closeJawsButton").disabled = true;
  $("openJawsButton").disabled = true;

  buildObject();
  moveSlider(num("dimA"));
}

function removeObject() {
  shape = null;
  buildObject();

  document.querySelectorAll("[data-shape]").forEach((b) =>
    b.classList.remove("active")
  );

  $("objectFields").hidden = true;
  $("objectHint").hidden = false;

  $("removeButton").disabled =
    $("removeObjectButton").disabled = true;

  $("closeJawsButton").disabled = false;
  $("openJawsButton").disabled = false;

  moveSlider(opening);
}

/* ---------- movement and reading ---------- */

function moveSlider(mm) {
  // With an object in the jaws, the opening is fixed at its size.
  opening = shape
    ? num("dimA")
    : THREE.MathUtils.clamp(snap(Number(mm) || 0), 0, MAX);

  $("jawSlider").disabled = Boolean(shape);
  $("jawValue").disabled = Boolean(shape);

  if (slider) {
    slider.position.x = closedX + opening * MM;
  }

  $("jawSlider").value = opening;

  if (document.activeElement !== $("jawValue")) {
    $("jawValue").value = opening.toFixed(2);
  }

  $("status").textContent = shape
    ? "Jaws are locked on the object. Remove it to move them."
    : opening === 0
      ? "Jaws fully closed."
      : opening === MAX
        ? "Jaws fully open."
        : "Jaws partly open.";

  update();
}

function update() {
  placeMainScale();

  const { main, div, value } = reading();

  const set = (id, t) => {
    $(id).textContent = t;
  };

  set("msrValue", `${main} mm`);
  set("vcValue", div);
  set("vernierContribution", `${(div * 0.05).toFixed(2)} mm`);
  set("observedValue", `${value.toFixed(2)} mm`);
  set("zeroErrorCalc", `${zeroError.toFixed(2)} mm`);
  set("zeroCorrection", `${(0 - zeroError).toFixed(2)} mm`);

  $("finalReading").innerHTML =
    `${(value - zeroError).toFixed(2)} <small>mm</small>`;

  set("roundingNote", "Reading taken from the current jaw position.");

  if (!$("scaleInset").hidden) {
    drawInset();
  }
}

function drawInset() {
  const c = $("scaleCanvas");
  const g = c.getContext("2d");

  const { main, div } = reading();
  const start = opening + zeroError - 2;
  const k = c.width / 23;

  const line = (mm, y1, y2, color) => {
    g.fillStyle = color;
    g.fillRect(
      (mm - start) * k - 1.5,
      y1,
      3,
      y2 - y1
    );
  };

  g.fillStyle = "#c9cdd1";
  g.fillRect(0, 0, c.width, c.height);

  g.textAlign = "center";
  g.font = "bold 24px Arial";

  for (let i = Math.floor(start); i <= start + 23; i++) {
    line(
      i,
      i % 10 === 0 ? 60 : i % 5 === 0 ? 80 : 100,
      150,
      "#000"
    );

    if (i % 5 === 0) {
      g.fillStyle = "#000";
      g.fillText(i, (i - start) * k, 48);
    }
  }

  for (let i = 0; i <= 20; i++) {
    const x = opening + zeroError + i * 0.95;

    line(x, 150, i % 2 ? 190 : 215, "#000");

    if (i % 2 === 0) {
      g.fillStyle = "#000";
      g.fillText(i / 2, (x - start) * k, 245);
    }
  }

  g.fillStyle = "#000";
  g.fillText("mm", c.width - 28, 48);
  g.fillText(
    `${main} mm + ${div} × 0.05 mm`,
    c.width / 2,
    285
  );
}

function setZero(v, apply) {
  const safe = THREE.MathUtils.clamp(
    Number(v) || 0,
    -ZERO_LIMIT,
    ZERO_LIMIT
  );

  $("zeroSlider").value = safe;

  if (document.activeElement !== $("zeroInput")) {
    $("zeroInput").value = safe.toFixed(2);
  }

  if (document.activeElement !== $("zeroValue")) {
    $("zeroValue").value = safe.toFixed(2);
  }

  if (!apply) return;

  zeroError = snap(safe);

  $("zeroApplyStatus").textContent =
    `Zero error applied: ${zeroError.toFixed(2)} mm`;

  update();
}

/* ---------- camera ---------- */

function look(x, y, widthMm, heightMm) {
  const t = Math.tan(
    THREE.MathUtils.degToRad(camera.fov / 2)
  );

  const d = Math.max(
    widthMm * MM / (2 * t * camera.aspect),
    heightMm * MM / (2 * t)
  );

  controls.target.set(x, y, 0);
  camera.position.set(x, y, d);
  controls.update();
}

const fullView = () =>
  look(0.098, -0.022, 215, 110);

const jawView = () =>
  look(
    FIXED_FACE + opening * MM / 2 + 0.008,
    -0.025,
    Math.max(70, opening + 50),
    85
  );

const zoom = (f) =>
  camera.position
    .sub(controls.target)
    .multiplyScalar(f)
    .add(controls.target);

new ResizeObserver(() => {
  const w = viewer.clientWidth || 1;
  const h = viewer.clientHeight || 1;

  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  fullView();
}).observe(viewer);

/* ---------- controls ---------- */

const on = (id, type, fn) =>
  $(id).addEventListener(type, fn);

$("jawSlider").max = MAX;

document.querySelector(
  "#jawPanel .range-labels span:last-child"
).textContent = `${MAX.toFixed(2)} mm`;

["dimA", "dimB", "dimC"].forEach((id) => {
  $(id).max = MAX;
});

$("jawSlider").step = "any";

on("jawSlider", "input", (e) => {
  const v = Number(e.target.value);
  moveSlider(v > MAX - 0.05 ? MAX : v);
});

on("closeJawsButton", "click", () => {
  if (!shape) moveSlider(0);
});

on("openJawsButton", "click", () => {
  if (!shape) moveSlider(MAX);
});

on("removeButton", "click", removeObject);
on("removeObjectButton", "click", removeObject);

document.querySelectorAll("[data-shape]").forEach((b) =>
  b.addEventListener("click", () =>
    selectObject(b.dataset.shape)
  )
);

["dimA", "dimB", "dimC"].forEach((id) =>
  on(id, "input", () => {
    buildObject();
    if (id === "dimA") {
      moveSlider(num("dimA"));
    }
  })
);

on("zeroSlider", "input", (e) =>
  setZero(e.target.value)
);

on("zeroInput", "input", (e) =>
  setZero(e.target.value)
);

on("applyZeroButton", "click", () =>
  setZero($("zeroSlider").value, true)
);

on("zeroResetButton", "click", () =>
  setZero(0, true)
);

on("fitButton", "click", fullView);
on("jawsButton", "click", jawView);

on("zoomInButton", "click", () => zoom(0.82));
on("zoomOutButton", "click", () => zoom(1.22));

on("scaleButton", "click", () => {
  $("scaleInset").hidden = !$("scaleInset").hidden;
  update();
});

on("closeInsetButton", "click", () => {
  $("scaleInset").hidden = true;
});

/* ---------- editable number boxes ---------- */

function typingBox(id, min, max, apply) {
  const box = document.createElement("input");

  Object.assign(box, {
    id,
    type: "number",
    step: 0.05,
    min,
    max,
    inputMode: "decimal",
    value: "0.00",
    autocomplete: "off",
    autocorrect: "off",
    spellcheck: false
  });

  box.className = "readout";
  box.title = "Tap and type a value in mm";
  box.setAttribute("enterkeyhint", "done");
  box.setAttribute("autocapitalize", "off");

  box.style.cssText =
    "width:104px;color:#fff;font:inherit;font-size:16px;";

  $(id).replaceWith(box);

  box.addEventListener("change", () => {
    const value = Number(box.value);

    if (Number.isFinite(value)) {
      apply(value);
    }

    box.blur();

    if (id === "jawValue") {
      box.value = opening.toFixed(2);
    } else {
      box.value = zeroError.toFixed(2);
    }
  });

  // Do not automatically select all text on focus.
  box.addEventListener("focus", () => {
    box.style.userSelect = "none";
    box.style.webkitUserSelect = "none";
  });

  box.addEventListener("contextmenu", (event) => {
    event.preventDefault();
  });

  box.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      box.dispatchEvent(new Event("change"));
    }
  });
}

typingBox("jawValue", 0, MAX, moveSlider);

typingBox(
  "zeroValue",
  -ZERO_LIMIT,
  ZERO_LIMIT,
  (v) => setZero(v, true)
);

["zeroSlider", "zeroInput"].forEach((id) => {
  $(id).min = -ZERO_LIMIT;
  $(id).max = ZERO_LIMIT;
});

document.querySelectorAll(
  "#zeroPanel .range-labels span"
).forEach((el, i) => {
  el.textContent = [
    `−${ZERO_LIMIT} mm`,
    "0 mm",
    `+${ZERO_LIMIT} mm`
  ][i];
});

const zeroLabel = document.querySelector(
  'label[for="zeroInput"]'
);

if (zeroLabel) {
  zeroLabel.textContent =
    `Or type the zero error you want (−${ZERO_LIMIT} to +${ZERO_LIMIT} mm)`;
}

// Only one typing box is needed for zero error.
$("zeroInput").closest(".zero-type").hidden = true;

/* ---------- show jaw slider ---------- */

$("jawPanel")
  .querySelector('.panel-toggle[aria-expanded="false"]')
  ?.click();

/* ---------- model ---------- */

new GLTFLoader().load(
  "./verniercaliper.glb",

  (gltf) => {
    const root = gltf.scene;
    root.rotation.x = -Math.PI / 2;

    root.traverse((n) => {
      if (n.isMesh) {
        n.material = steel;
      }

      if (!slider && /part[ _]?2/i.test(n.name)) {
        slider = n;
      }
    });

    scene.add(root);

    if (!slider) {
      $("status").textContent =
        "Sliding jaw not found in the model.";
      return;
    }

    closedX =
      slider.position.x - (MOVING_FACE - FIXED_FACE);

    addMainScale();
    moveSlider(opening);
    detailSlider();
    fullView();
  },

  undefined,

  () => {
    $("status").textContent =
      "Could not load verniercaliper.glb. Keep it beside index.html and run a local server.";
  }
);

update();

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});
