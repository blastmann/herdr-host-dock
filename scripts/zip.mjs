import { crc32 } from "node:zlib";

// A small STORE-only ZIP writer for flat, UTF-8 mod sources. Fixed DOS date
// (1980-01-01), time, attributes and order make output independent of the OS.
function uint16(value) {
  const bytes = Buffer.alloc(2);
  bytes.writeUInt16LE(value);
  return bytes;
}

function uint32(value) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
}

export function archive({ id, files }) {
  const body = [], index = [];
  let offset = 0;
  for (const name of [...files.keys()].sort()) {
    const path = Buffer.from(`mods/${id}/${name}`);
    const data = Buffer.from(files.get(name));
    const fields = [
      uint16(20), uint16(0x800), uint16(0), uint16(0), uint16(0x21),
      uint32(crc32(data)), uint32(data.length), uint32(data.length),
      uint16(path.length), uint16(0),
    ];
    const local = Buffer.concat([uint32(0x04034b50), ...fields, path]);
    body.push(local, data);
    index.push(Buffer.concat([
      uint32(0x02014b50), uint16(20), ...fields,
      uint16(0), uint16(0), uint16(0), uint32(0), uint32(offset), path,
    ]));
    offset += local.length + data.length;
  }
  const directory = Buffer.concat(index);
  const end = [
    uint32(0x06054b50), uint16(0), uint16(0), uint16(files.size), uint16(files.size),
    uint32(directory.length), uint32(offset), uint16(0),
  ];
  return Buffer.concat([...body, directory, ...end]);
}
