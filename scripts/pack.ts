/**
 * deno task pack: zips package/ into dist/<handle>-<version>.zip, ready to upload (Apps › Private
 * apps, or to Shintro for the App Store). Paths use "/" on every OS (Windows' own "Compress to zip"
 * can write "\", which Shintro refuses). The app check runs on upload: 0 errors is required.
 * No dependency: CompressionStream deflates.
 */

const ROOT = new URL("../package/", import.meta.url);
const files = new Map<string, Uint8Array>();
async function walk(dir: URL, prefix: string) {
  for await (const entry of Deno.readDir(dir)) {
    if (entry.name.startsWith(".")) continue;
    const path = prefix + entry.name;
    if (entry.isDirectory) await walk(new URL(entry.name + "/", dir), path + "/");
    else if (entry.isFile) files.set(path, await Deno.readFile(new URL(entry.name, dir)));
  }
}
await walk(ROOT, "");

const manifest = JSON.parse(new TextDecoder().decode(files.get("app.json")));
await Deno.mkdir(new URL("../dist/", import.meta.url), { recursive: true });
const out = new URL(`../dist/${manifest.handle}-${manifest.version}.zip`, import.meta.url);
await Deno.writeFile(out, await zip(files));
console.log(`${files.size} files → dist/${manifest.handle}-${manifest.version}.zip`);

async function zip(entries: Map<string, Uint8Array>) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (data: Uint8Array) => {
    let crc = 0xffffffff;
    for (const byte of data) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };
  const deflate = async (data: Uint8Array) =>
    new Uint8Array(
      await new Response(new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw")))
        .arrayBuffer(),
    );
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [path, content] of entries) {
    const name = new TextEncoder().encode(path);
    const data = await deflate(content);
    const crc = crc32(content);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, 8, true); // deflate
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, content.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const entry = new Uint8Array(46 + name.length);
    const cv = new DataView(entry.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, content.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    entry.set(name, 46);
    parts.push(local, data);
    central.push(entry);
    offset += local.length + data.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.size, true);
  ev.setUint16(10, entries.size, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  return new Uint8Array(await new Blob([...parts, ...central, end] as BlobPart[]).arrayBuffer());
}
