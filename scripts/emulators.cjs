// Starts the Firebase emulators with Java on PATH (Windows installs often
// don't refresh PATH in the current session).
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const javaHome = 'C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.13.10002-hotspot';
const javaBin = path.join(javaHome, 'bin');
if (fs.existsSync(path.join(javaBin, 'java.exe'))) {
  process.env.PATH = `${javaBin}${path.delimiter}${process.env.PATH || ''}`;
  process.env.JAVA_HOME = javaHome;
}

const firebase = process.platform === 'win32' ? 'firebase.cmd' : 'firebase';
const result = spawnSync(firebase, ['emulators:start', '--project', 'demo-roadbeacon'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}
process.exit(result.status ?? 1);
