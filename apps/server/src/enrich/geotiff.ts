// Reads windows out of the tiled, deflated, float GeoTIFFs that Open Buildings 2.5D publishes, by byte range, so a
// building needs only the few 512-pixel blocks under it and never the whole 1.6 GB file.
import { open } from "node:fs/promises";
import { inflateSync } from "node:zlib";

export type ByteSource = (offset: number, length: number) => Promise<Buffer>;

export function fileSource(path: string): ByteSource {
  const handle = open(path, "r");
  return async (offset, length) => {
    const buf = Buffer.alloc(length);
    await (await handle).read(buf, 0, length, offset);
    return buf;
  };
}

export function httpSource(url: string): ByteSource {
  return async (offset, length) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, signal: AbortSignal.timeout(30000) });
        if (res.status === 206) return Buffer.from(await res.arrayBuffer());
        throw new Error(`raster returned ${res.status}`);
      } catch (e) {
        if (attempt >= 3) throw e;
        await new Promise((ok) => setTimeout(ok, 500 * attempt));
      }
    }
  };
}

type Layout = { width: number; height: number; tile: number; across: number; down: number; bands: number; offsets: number[]; counts: number[] };

/** One band-separate, tiled, deflate, floating-point-predicted float32 image. Other layouts are refused. */
export class Raster {
  private blocks = new Map<number, Promise<Float32Array>>();
  private constructor(private read: ByteSource, readonly layout: Layout) {}

  static async open(read: ByteSource): Promise<Raster> {
    const head = await read(0, 16);
    const le = head.toString("latin1", 0, 2) === "II";
    if (!le || head.readUInt16LE(2) !== 42) throw new Error("Not a little-endian classic TIFF");
    const at = head.readUInt32LE(4);
    const count = (await read(at, 2)).readUInt16LE(0);
    const dir = await read(at + 2, count * 12);
    const tags = new Map<number, { type: number; count: number; raw: Buffer }>();
    for (let i = 0; i < count; i++) tags.set(dir.readUInt16LE(i * 12), { type: dir.readUInt16LE(i * 12 + 2), count: dir.readUInt32LE(i * 12 + 4), raw: dir.subarray(i * 12 + 8, i * 12 + 12) });
    const size = (type: number) => (type === 3 ? 2 : type === 16 ? 8 : 4);
    const values = async (tag: number): Promise<number[]> => {
      const t = tags.get(tag);
      if (!t) throw new Error(`TIFF tag ${tag} missing`);
      const bytes = t.count * size(t.type) <= 4 ? t.raw : await read(t.raw.readUInt32LE(0), t.count * size(t.type));
      return Array.from({ length: t.count }, (_, i) => (t.type === 3 ? bytes.readUInt16LE(i * 2) : t.type === 16 ? Number(bytes.readBigUInt64LE(i * 8)) : bytes.readUInt32LE(i * 4)));
    };
    const one = async (tag: number) => (await values(tag))[0];
    const [width, height, tile, tileH, compression, planar, predictor, bands] = await Promise.all([256, 257, 322, 323, 259, 284, 317, 277].map(one));
    const format = await values(339);
    const bits = await values(258);
    if (tile !== tileH || compression !== 8 || planar !== 2 || predictor !== 3 || format.some((f) => f !== 3) || bits.some((b) => b !== 32)) {
      throw new Error("Unsupported GeoTIFF layout");
    }
    const [offsets, counts] = await Promise.all([values(324), values(325)]);
    const across = Math.ceil(width / tile);
    const down = Math.ceil(height / tile);
    return new Raster(read, { width, height, tile, across, down, bands, offsets, counts });
  }

  private block(band: number, bx: number, by: number): Promise<Float32Array> {
    const { tile, across, down, offsets, counts } = this.layout;
    const index = band * across * down + by * across + bx;
    let job = this.blocks.get(index);
    if (!job) {
      job = this.read(offsets[index], counts[index]).then((z) => unpredict(inflateSync(z), tile));
      this.blocks.set(index, job);
      if (this.blocks.size > 400) this.blocks.delete(this.blocks.keys().next().value!);
    }
    return job;
  }

  /** Pixels [col0, col1) × [row0, row1) of one band, row by row. Outside the image reads as NaN. */
  async window(band: number, col0: number, row0: number, col1: number, row1: number): Promise<Float32Array> {
    const { tile, width, height } = this.layout;
    const w = col1 - col0;
    const out = new Float32Array(w * (row1 - row0)).fill(NaN);
    const jobs: Promise<void>[] = [];
    for (let by = Math.max(0, Math.floor(row0 / tile)); by <= Math.min(Math.ceil(height / tile) - 1, Math.floor((row1 - 1) / tile)); by++) {
      for (let bx = Math.max(0, Math.floor(col0 / tile)); bx <= Math.min(Math.ceil(width / tile) - 1, Math.floor((col1 - 1) / tile)); bx++) {
        jobs.push(this.block(band, bx, by).then((data) => {
          for (let r = Math.max(row0, by * tile); r < Math.min(row1, (by + 1) * tile, height); r++) {
            for (let c = Math.max(col0, bx * tile); c < Math.min(col1, (bx + 1) * tile, width); c++) {
              out[(r - row0) * w + (c - col0)] = data[(r - by * tile) * tile + (c - bx * tile)];
            }
          }
        }));
      }
    }
    await Promise.all(jobs);
    return out;
  }
}

/** Undoes TIFF predictor 3: bytes differenced along each row, then stored as byte planes, most significant first. */
export function unpredict(bytes: Buffer, tile: number): Float32Array {
  const out = new Float32Array(tile * tile);
  const view = new Uint8Array(out.buffer);
  const rowBytes = tile * 4;
  const row = new Uint8Array(rowBytes);
  for (let r = 0; r < tile; r++) {
    const base = r * rowBytes;
    row[0] = bytes[base];
    for (let i = 1; i < rowBytes; i++) row[i] = (row[i - 1] + bytes[base + i]) & 255;
    for (let k = 0; k < tile; k++) for (let b = 0; b < 4; b++) view[base + k * 4 + b] = row[(3 - b) * tile + k];
  }
  return out;
}
