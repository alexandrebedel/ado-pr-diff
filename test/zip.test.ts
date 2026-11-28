import { describe, expect, it } from 'vitest';
import { unzip } from '../src/content/ado/zip';

const encoder = new TextEncoder();
const reverse = (data: Uint8Array) => Promise.resolve(data.slice().reverse());

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function header(size: number, fields: Array<[number, number, 2 | 4]>): Uint8Array {
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  for (const [at, value, width] of fields) {
    if (width === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
  }
  return bytes;
}

function zip(files: Array<{ name: string; data: string; deflated?: boolean }>): Uint8Array {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const raw = encoder.encode(file.data);
    const body = file.deflated ? raw.slice().reverse() : raw;
    const name = encoder.encode(file.name);
    const method = file.deflated ? 8 : 0;
    parts.push(
      header(30, [
        [0, 0x04034b50, 4],
        [8, method, 2],
        [18, body.length, 4],
        [22, raw.length, 4],
        [26, name.length, 2],
      ]),
      name,
      body,
    );
    directory.push(
      header(46, [
        [0, 0x02014b50, 4],
        [10, method, 2],
        [20, body.length, 4],
        [24, raw.length, 4],
        [28, name.length, 2],
        [42, offset, 4],
      ]),
      name,
    );
    offset += 30 + name.length + body.length;
  }
  const central = concat(directory);
  const end = header(22, [
    [0, 0x06054b50, 4],
    [8, files.length, 2],
    [10, files.length, 2],
    [12, central.length, 4],
    [16, offset, 4],
  ]);
  return concat([...parts, central, end]);
}

const ID_A = 'a'.repeat(40);
const ID_B = 'B'.repeat(40);
const text = (data: Uint8Array | null | undefined) => new TextDecoder().decode(data ?? new Uint8Array());

describe('unzip', () => {
  it('reads compressed and stored entries by blob id', async () => {
    const entries = await unzip(
      zip([
        { name: ID_A, data: 'hello\nworld', deflated: true },
        { name: ID_B, data: 'stored text' },
      ]),
      1000,
      reverse,
    );
    expect(text(entries.get(ID_A)?.data)).toBe('hello\nworld');
    expect(text(entries.get(ID_B.toLowerCase())?.data)).toBe('stored text');
  });

  it('skips entries above the size limit', async () => {
    const entries = await unzip(zip([{ name: ID_A, data: 'x'.repeat(50) }]), 10, reverse);
    expect(entries.get(ID_A)).toEqual({ size: 50, data: null });
  });

  it('rejects data that is not a zip archive', async () => {
    await expect(unzip(new Uint8Array(64), 10, reverse)).rejects.toThrow();
  });

  it('rejects zip64 entries instead of reading the sentinel as a size', async () => {
    const bytes = zip([{ name: ID_A, data: 'hello' }]);
    const view = new DataView(bytes.buffer);
    const directory = view.getUint32(bytes.length - 22 + 16, true);
    view.setUint32(directory + 24, 0xffffffff, true);
    await expect(unzip(bytes, 1000, reverse)).rejects.toThrow(/Zip64/);
  });

  it('rejects entries whose content does not match the declared size', async () => {
    const grow = (data: Uint8Array) => Promise.resolve(new Uint8Array(data.length + 5));
    await expect(unzip(zip([{ name: ID_A, data: 'hello', deflated: true }]), 1000, grow)).rejects.toThrow(/size mismatch/);
  });
});
