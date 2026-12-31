const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const assert = require('node:assert/strict');

const python = process.env.PYTHON_EXECUTABLE
  || (process.platform === 'win32' ? 'python' : 'python3');
const probe = spawnSync(python, ['-c', 'import cv2, numpy'], {
  shell: false,
  windowsHide: true,
});
const unavailable = probe.error || probe.status !== 0;

test('OpenCV CLI detects resized, dark, and blurred image characteristics', {
  skip: unavailable && 'OpenCV Python dependencies are not installed for this interpreter',
}, () => {
  const result = spawnSync(
    python,
    ['-m', 'unittest', 'discover', '-s', 'opencv-worker', '-p', 'test_photo_checks.py'],
    {
      cwd: path.resolve(__dirname, '..'),
      encoding: 'utf8',
      shell: false,
      windowsHide: true,
      timeout: 30000,
    },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});
