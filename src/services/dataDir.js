const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

let dir = path.join(__dirname, '../../data');
if (process.env.NODE_TEST_CONTEXT) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'goose-'));
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
}

module.exports = dir;
