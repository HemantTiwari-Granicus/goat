import { opendirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const directory = join(homedir(), 'Library', 'Application Support', 'Firefox');
try {
  opendirSync(directory).closeSync();
  console.log(JSON.stringify({ accessible: true }));
} catch (error) {
  console.log(JSON.stringify({ accessible: false, code: error.code, syscall: error.syscall }));
  process.exitCode = 1;
}
