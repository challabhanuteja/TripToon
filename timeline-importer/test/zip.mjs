import { deflateRawSync } from 'node:zlib';

// A small zip writer, only for the tests.
export function zip(files) {
  const parts = [];
  const dir = [];
  let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const n = Buffer.from(name);
    const raw = Buffer.from(body);
    const packed = deflateRawSync(raw);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(packed.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, packed);
    dir.push(c, n);
    at += 30 + n.length + packed.length;
  }
  const d = Buffer.concat(dir);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return new Blob([...parts, d, e]);
}
