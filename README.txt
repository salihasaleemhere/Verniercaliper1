VERNIER CALLIPER PRECISION LAB — CALIPER-ONLY REBUILD

This package is built around your supplied Onshape model. It contains only:
- index.html — the Precision Lab page and its controls
- script.js — the caliper-specific viewer, movement, practice objects and calculations
- verniercaliper.glb — your original Onshape 3D model

INSTALLATION
Upload these three files together into the ROOT of the GitHub Pages repository/folder:
  index.html
  script.js
  verniercaliper.glb
Keep the filenames exactly as written. Do not upload the ZIP itself as the website.

MODEL PRESERVATION
The GLB is copied unchanged. The script uses the GLB's exact assembly nodes:
- occurrence of Part 1 — fixed assembly
- occurrence of Part 2 — movable assembly
It does not redraw, replace, or edit your engraved CAD geometry. The script applies a satin-steel material treatment at runtime only.

LOADING
The GLB uses KHR_draco_mesh_compression. The viewer tries the versioned Google Draco decoder first and a Three.js CDN decoder as a fallback. The page also shows a more useful error if both attempts fail. The browser needs internet access for Three.js and decoder files.

AFTER UPLOAD
1. Wait for GitHub Pages to finish deploying.
2. Open the published site in a private/incognito tab, or clear the cached site data.
3. Confirm the three files are in the same published folder (not inside an extra subfolder).

CHECKS PERFORMED HERE
- JavaScript syntax check
- Required HTML element ID check
- ZIP integrity check

A complete live browser/WebGL test was not available in this environment. The actual phone/browser render must still be checked after deployment.
