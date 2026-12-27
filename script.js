
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

const viewer = document.getElementById("viewer");
const status = document.getElementById("status");

if (!viewer) {
  throw new Error("The 3D viewer element was not found.");
}

function showStatus(message) {
  if (status) status.textContent = message;
}

// Scene
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

// Camera
const camera = new THREE.PerspectiveCamera(
  35,
  viewer.clientWidth / viewer.clientHeight,
  0.01,
  10000
);

// Renderer
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: false
});

renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(viewer.clientWidth, viewer.clientHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;

viewer.appendChild(renderer.domElement);

// Controls
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = true;
controls.minDistance = 0.01;
controls.maxDistance = 10000;

// Lighting
scene.add(new THREE.AmbientLight(0xffffff, 1.5));

const keyLight = new THREE.DirectionalLight(0xffffff, 2.0);
keyLight.position.set(5, 8, 10);
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0xffffff, 1.0);
fillLight.position.set(-8, 3, -5);
scene.add(fillLight);

// Draco loader (needed if your GLB uses Draco compression)
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath(
  "https://www.gstatic.com/draco/versioned/decoders/1.5.7/"
);

const loader = new GLTFLoader();
loader.setDRACOLoader(dracoLoader);

// Load your original Onshape model
showStatus("Loading original caliper...");

loader.load(
  "./verniercaliper.glb",

  (gltf) => {
    const caliper = gltf.scene;

    // Do not modify geometry, materials, textures or proportions.
    scene.add(caliper);

    // Find the model's original bounding box for camera positioning.
    const box = new THREE.Box3().setFromObject(caliper);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    // Point the camera at the centre without moving the model.
    controls.target.copy(center);

    const maxDimension = Math.max(size.x, size.y, size.z);
    const aspect = viewer.clientWidth / viewer.clientHeight;
    const verticalFov = THREE.MathUtils.degToRad(camera.fov);
    const horizontalFov = 2 * Math.atan(
      Math.tan(verticalFov / 2) * aspect
    );

    const limitingFov = Math.min(verticalFov, horizontalFov);
    const distance = (maxDimension / 2) /
      Math.tan(limitingFov / 2) * 1.25;

    // Choose a viewing direction that shows the complete model.
    camera.position.set(
      center.x,
      center.y,
      center.z + distance
    );

    camera.near = Math.max(maxDimension / 10000, 0.001);
    camera.far = Math.max(maxDimension * 100, distance * 10);
    camera.updateProjectionMatrix();

    controls.minDistance = Math.max(maxDimension * 0.01, 0.001);
    controls.maxDistance = distance * 10;
    controls.update();

    showStatus("Original caliper loaded.");
  },

  undefined,

  (error) => {
    console.error("Caliper loading error:", error);
    showStatus("Could not load caliper. Check the GLB filename and browser console.");
  }
);

// Resize
function resizeViewer() {
  const width = viewer.clientWidth;
  const height = viewer.clientHeight;

  if (!width || !height) return;

  camera.aspect = width / height;
  camera.updateProjectionMatrix();

  renderer.setSize(width, height);
}

const resizeObserver = new ResizeObserver(resizeViewer);
resizeObserver.observe(viewer);

// Animation
function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}

animate();

// Clean up on page exit
window.addEventListener("beforeunload", () => {
  resizeObserver.disconnect();
  controls.dispose();
  dracoLoader.dispose();
  renderer.dispose();
});
