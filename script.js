import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const MM = 0.001;
const MAX = 5.63904 * 25.4;
const FIXED_FACE = 0.013763;
const MOVING_FACE = 0.046287;
const ZERO_X = 0.016584;

const ZERO_LIMIT = 50;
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

const softLight = new THREE.DirectionalLight(0xffffff, 0.6);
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
let vernier = null;

/* ---------- stainless steel finish ---------- */

const steel = new THREE.MeshStandardMaterial({
  color: 0xc8ccd0,
  metalness: 0.9,
  roughness: 0.26,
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

  clip[0].constant =
    -(zeroError < 0 ? 0.001 : Math.max(0.001, zero - 0.0025));

  clip[1].constant =
    Math.min(
      0.187,
      zero + (Math.max(150, MAX + zeroError) + 16) * MM
    );
}

function addMainScale() {
  main = makeStrip(-54, 204, 11, (line, text) => {
    for (let i = -50; i <= 200; i++) {
      const len =
        i % 10 === 0 ? 5 :
        i % 5 === 0 ? 4 : 3;

      line(i, 11 - len, 11, "#000");

      if (i % 10 === 0 && i !== 160) {
        text(String(i), i, 3.2, 3.6);
      }
    }

    text("mm", 160, 3.2, 3);
  }, false, 15);

  main.material.clippingPlanes = clip;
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

function drawVernier() {
  if (vernier) return;

  vernier = makeStrip(-3, 28, 5.5, (line, text) => {
    for (let i = 0; i <= 20; i++) {
      line(i * 0.95, 0, i % 2 === 0 ? 3.4 : 2.5);

      if (i % 2 === 0) {
        text(String(i / 2), i * 0.95, 4.4, 1.7);
      }
    }
  });

  vernier.position.set(0, -0.022, 0.00206);
  scene.add(vernier);
}

/* ---------- grip lines ---------- */

const gripMaterial = new THREE.MeshStandardMaterial({
  color: 0x3c4045,
  metalness: 0.8,
  roughness: 0.4
});

function addRidge(x, y, z, sx, sy, sz) {
  const ridge = new THREE.Mesh(
    new THREE.BoxGeometry(sx, sy, sz),
    gripMaterial
  );
  ridge.position.set(x, y, z);
  scene.add(ridge);
  slider.attach(ridge); // moves with the sliding jaw
  return ridge;
}

// Finds the outermost surface of the slider, looking from above or below.
function probeSlider(fromMm, toMm, side) {
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -side, 0);
  const hits = [];
  const zero = ZERO_X + opening * MM;

  for (let x = fromMm; x <= toMm; x += 0.4) {
    for (let z = -12; z <= 12; z += 0.4) {
      ray.set(new THREE.Vector3(zero + x * MM, side * 0.2, z * MM), down);
      const hit = ray.intersectObject(slider, true)[0];
      if (hit) hits.push(hit.point);
    }
  }

  return hits;
}

function addGripLines() {
  scene.updateMatrixWorld(true);

  const topHits = probeSlider(4, 13, 1);
  const lowHits = probeSlider(12, 32, -1);

  // Locking screw: upright lines around the knob.
  if (topHits.length) {
    const top = Math.max(...topHits.map((p) => p.y));
    const cap = new THREE.Box3().setFromPoints(
      topHits.filter((p) => top - p.y < 0.4 * MM)
    );
    const mid = cap.getCenter(new THREE.Vector3());
    const r = (cap.max.x - cap.min.x) / 2 + 0.2 * MM;

    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      addRidge(
        mid.x + r * Math.cos(a),
        top - 1.6 * MM,
        mid.z + r * Math.sin(a),
        0.2 * MM, 2.8 * MM, 0.2 * MM
      );
    }
  }

  // Finger grip: lines across the bottom edge of the wheel.
  if (lowHits.length) {
    const bottom = Math.min(...lowHits.map((p) => p.y));
    const rim = lowHits.filter((p) => p.y - bottom < 2.5 * MM);

    for (let x = 12; x <= 32; x += 0.8) {
      const wx = ZERO_X + (opening + x) * MM;
      const column = rim.filter((p) => Math.abs(p.x - wx) < 0.2 * MM);
      if (!column.length) continue;

      const y = Math.min(...column.map((p) => p.y));
      const zs = column.map((p) => p.z);
      const z1 = Math.min(...zs);
      const z2 = Math.max(...zs);

      addRidge(wx, y, (z1 + z2) / 2, 0.3 * MM, 0.5 * MM, z2 - z1 + 0.4 * MM);
    }
  }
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
  drawVernier();

  if (vernier) {
    vernier.position.x = ZERO_X + opening * MM;
  }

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
  setZero($("zeroInput").value, true)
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
    addGripLines();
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
