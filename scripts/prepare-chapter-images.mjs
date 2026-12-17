// Offline only. Reuse the repo's locked Sharp version without adding a web runtime dependency.
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const sharp = createRequire(new URL('../backend/package.json', import.meta.url))('sharp');
const directory = new URL('../public/images/client-design/', import.meta.url);
await mkdir(new URL('responsive/', directory), { recursive: true });

for (const chapter of [1, 2, 3, 5, 7, 8]) {
  const name = 'chapter-' + chapter;
  const source = fileURLToPath(new URL(name + '.webp', directory));
  const widths = [640, 1280];
  if ([1, 5, 8].includes(chapter)) widths.push(1920);
  for (const width of widths) {
    const target = new URL(`responsive/${name}-${width}.webp`, directory);
    const info = await sharp(source)
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 82, effort: 5 })
      .toFile(fileURLToPath(target));
    if (info.width !== width) throw new Error(`${source} too small for ${width}w`);
    console.log(name, width, info.size);
  }
}
