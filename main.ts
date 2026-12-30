// ZEC Long Perp Desk sandbox entrypoint (Node 22, standard library only).
// The live bot trades on our own infrastructure; this sandbox program
// only copies the bind receipt PREDICTED.json from the repository
// root (/bot) to /output/PREDICTED.json, byte for byte, so the
// grader reads exactly the receipt that was committed.

import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const botDir = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(outputDir, { recursive: true });
try {
  copyFileSync(join(botDir, 'PREDICTED.json'), join(outputDir, 'PREDICTED.json'));
} catch (err) {
  console.error(`PREDICTED.json could not be copied from ${botDir}: ${(err as Error).message}`);
  process.exit(1);
}
