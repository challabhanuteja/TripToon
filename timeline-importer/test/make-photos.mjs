// Made-up photos for the tests, with the same hidden notes (EXIF) as photos from a phone.

const PIXEL = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APn+v//Z', 'base64');

/**
 * @param {string} taken  the clock at the place, like "2026-03-01 09:30:00"
 * @param {{ lat?, lng?, zone?, big?, picture? }} options  no lat: a photo without a place, zone: "+05:30",
 *   big: the other byte order, picture: a real JPEG to put the notes in
 */
export function photo(taken, { lat, lng, zone, big = false, picture = PIXEL } = {}) {
  const ascii = (s) => ({ type: 2, count: s.length + 1, data: Buffer.from(`${s}\0`) });
  const u32 = (n) => { const b = Buffer.alloc(4); big ? b.writeUInt32BE(n) : b.writeUInt32LE(n); return b; };
  const u16 = (n) => { const b = Buffer.alloc(2); big ? b.writeUInt16BE(n) : b.writeUInt16LE(n); return b; };
  const degrees = (v) => {
    const d = Math.floor(Math.abs(v)), m = (Math.abs(v) - d) * 60, s = Math.round((m - Math.floor(m)) * 6000);
    return { type: 5, count: 3, data: Buffer.concat([d, 1, Math.floor(m), 1, s, 100].map(u32)) };
  };
  const table = (tags, at) => {
    let extra = at + 2 + tags.length * 12 + 4;
    const rows = [], after = [];
    for (const [tag, { type, count, data }] of tags) {
      rows.push(u16(tag), u16(type), u32(count));
      if (data.length <= 4) rows.push(data, Buffer.alloc(4 - data.length));
      else { rows.push(u32(extra)); after.push(data); extra += data.length; }
    }
    return Buffer.concat([u16(tags.length), ...rows, u32(0), ...after]);
  };
  const link = (n) => ({ type: 4, count: 1, data: u32(n) });
  const clock = ascii(taken.replaceAll('-', ':'));
  const own = [[0x9003, clock], ...(zone ? [[0x9011, ascii(zone)]] : [])];
  const gps = lat === undefined ? [] : [[1, ascii(lat < 0 ? 'S' : 'N')], [2, degrees(lat)], [3, ascii(lng < 0 ? 'W' : 'E')], [4, degrees(lng)]];
  const ownAt = 8 + 2 + 24 + 4, first = table(own, ownAt), gpsAt = ownAt + first.length;
  const notes = Buffer.concat([Buffer.from(big ? 'MM' : 'II'), u16(42), u32(8), table([[0x8769, link(ownAt)], [0x8825, link(gpsAt)]], 8), first, table(gps, gpsAt)]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1);
  head.writeUInt16BE(notes.length + 8, 2);
  return Buffer.concat([picture.subarray(0, 2), head, Buffer.from('Exif\0\0'), notes, picture.subarray(2)]);
}
