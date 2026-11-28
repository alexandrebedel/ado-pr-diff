export interface ZipEntry {
  size: number;
  data: Uint8Array | null;
}

export type Inflate = (data: Uint8Array, limit: number) => Promise<Uint8Array>;

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_ENTRY = 0x04034b50;
const ZIP64 = 0xffffffff;
const SHA1 = /^[0-9a-f]{40}/;

export async function inflateRaw(data: Uint8Array, limit: number): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      void reader.cancel();
      throw new Error('Zip entry larger than declared');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

function findEnd(view: DataView): number {
  const last = view.byteLength - 22;
  for (let i = last; i >= 0 && i >= last - 65535; i--) if (view.getUint32(i, true) === END_OF_DIRECTORY) return i;
  throw new Error('Invalid zip archive');
}

export async function unzip(bytes: Uint8Array, maxEntry: number, inflate: Inflate = inflateRaw): Promise<Map<string, ZipEntry>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEnd(view);
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const entries = new Map<string, ZipEntry>();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(offset, true) !== DIRECTORY_ENTRY) throw new Error('Invalid zip directory');
    const method = view.getUint16(offset + 10, true);
    const compressed = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength)).toLowerCase();
    offset += 46 + nameLength + extraLength + commentLength;
    const key = SHA1.exec(name)?.[0] ?? name;
    if (size === ZIP64 || compressed === ZIP64 || local === ZIP64) throw new Error('Zip64 archives are not supported');
    if (size > maxEntry) {
      entries.set(key, { size, data: null });
      continue;
    }
    if (view.getUint32(local, true) !== LOCAL_ENTRY) throw new Error('Invalid zip entry');
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + compressed);
    let data: Uint8Array;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflate(raw, size);
    else throw new Error(`Unsupported zip compression ${method}`);
    if (data.length !== size) throw new Error('Zip entry size mismatch');
    entries.set(key, { size, data });
  }
  return entries;
}
