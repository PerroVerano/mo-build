import { rmSync, rmdirSync } from 'node:fs';
import {
  dist,
  kit,
  outputs,
  checkOutputs,
  web,
  webPage,
  webLicense,
  checkWebOutputs,
} from './paths.js';

// Do not recursively clear dist. It may also contain a user's saved blueprint.
checkOutputs();
checkWebOutputs({ cleaning: true });
for (const path of [...outputs, webPage, webLicense]) rmSync(path, { force: true });
for (const path of [kit, web, dist]) {
  try {
    rmdirSync(path);
  } catch (error) {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
  }
}
