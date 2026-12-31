'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const androidDir = path.join(root, 'android');
const wrapper = path.join(androidDir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');

if (!fs.existsSync(androidDir) || !fs.existsSync(wrapper)) {
  console.error('The android folder is missing. Run "npx cap add android" first.');
  process.exit(1);
}

const build = spawnSync(wrapper, ['assembleDebug'], {
  cwd: androidDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

if (build.error) {
  console.error(build.error.message);
  process.exit(1);
}
if (build.status !== 0) {
  process.exit(build.status || 1);
}

const source = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (!fs.existsSync(source)) {
  console.error('Gradle finished, but the APK was not found at', source);
  process.exit(1);
}

const outDir = path.join(root, 'release');
fs.mkdirSync(outDir, { recursive: true });
const target = path.join(outDir, 'OpenWisper.apk');
fs.copyFileSync(source, target);
// Also keep the named copy that the release uploads for Android phones.
const named = path.join(outDir, 'OpenWisper for Android.apk');
fs.copyFileSync(source, named);
console.log(`APK written to ${path.relative(root, target)} (${(fs.statSync(target).size / 1048576).toFixed(1)} MB)`);
