/**
 * Renders Muni's icons from the SVG sources in apps/web/icons into apps/web/public/icons (feature 8
 * research R1). Run by hand with `pnpm --filter @muni/web render-icons` when the icon changes, and
 * commit the files: the build does not run it, so sharp's native binaries stay out of the image.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const sources = path.join(root, "icons");
const out = path.join(root, "public", "icons");
const accent = "#0b5cad";

const any = fs.readFileSync(path.join(sources, "muni-icon.svg"));
const maskable = fs.readFileSync(path.join(sources, "muni-icon-maskable.svg"));

const render = (svg: Buffer, size: number) =>
  sharp(svg, { density: 384 }).resize(size, size).png({ compressionLevel: 9 });

fs.mkdirSync(out, { recursive: true });
await render(any, 192).toFile(path.join(out, "icon-192.png"));
await render(any, 512).toFile(path.join(out, "icon-512.png"));
await render(maskable, 512).toFile(path.join(out, "maskable-512.png"));
// iOS fills transparent parts with black, so the touch icon is a solid square (R1).
await render(any, 180)
  .flatten({ background: accent })
  .toFile(path.join(out, "apple-touch-icon.png"));

/** A .ico file holding PNG images of the given sizes. */
async function ico(sizes: number[]): Promise<Buffer> {
  const images = await Promise.all(sizes.map((size) => render(any, size).toBuffer()));
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach((image, index) => {
    const size = sizes[index]!;
    const entry = 6 + 16 * index;
    header.writeUInt8(size, entry);
    header.writeUInt8(size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(image.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += image.length;
  });
  return Buffer.concat([header, ...images]);
}
fs.writeFileSync(path.join(out, "favicon.ico"), await ico([16, 32, 48]));
fs.copyFileSync(path.join(sources, "muni-icon.svg"), path.join(out, "favicon.svg"));
console.log("Wrote the icons to public/icons.");
