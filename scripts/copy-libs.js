// Copies browser builds of the libraries into www/lib (runs after npm install)
const fs = require('fs');
const path = require('path');
const nm = p => path.join(__dirname, '..', 'node_modules', p);
const out = path.join(__dirname, '..', 'www', 'lib');
const files = {
  'three.module.min.js': 'three/build/three.module.min.js',
  'OrbitControls.js': 'three/examples/jsm/controls/OrbitControls.js',
  'RoomEnvironment.js': 'three/examples/jsm/environments/RoomEnvironment.js',
  'jspdf.umd.min.js': 'jspdf/dist/jspdf.umd.min.js',
};
for (const [dst, src] of Object.entries(files)) {
  const to = path.join(out, dst);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(nm(src), to);
}
console.log(`copied ${Object.keys(files).length} library files to www/lib`);

// The ML Kit OCR plugin still lists the retired jcenter() repository; use mavenCentral() instead so Android builds resolve.
try {
  const g = path.join(__dirname, '..', 'node_modules', '@pantrist', 'capacitor-plugin-ml-kit-text-recognition', 'android', 'build.gradle');
  if (fs.existsSync(g)) { const s = fs.readFileSync(g, 'utf8'); if (s.includes('jcenter()')) { fs.writeFileSync(g, s.replace(/jcenter\(\)/g, 'mavenCentral()')); console.log('patched OCR plugin repositories'); } }
} catch (e) { console.warn('OCR plugin patch skipped:', e.message); }
