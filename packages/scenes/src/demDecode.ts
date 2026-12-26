export type DemTile = {
  width: number;
  height: number;
  elevations: Float32Array;
};

function terrariumHeight(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

function elevationsFromRgba(data: ArrayLike<number>, width: number, height: number): DemTile {
  const elevations = new Float32Array(width * height);
  for (let i = 0, p = 0; i < elevations.length; i++, p += 4) {
    elevations[i] = terrariumHeight(data[p], data[p + 1], data[p + 2]);
  }
  return { width, height, elevations };
}

function tileLooksValid(tile: DemTile): boolean {
  return tile.width > 0 && tile.height > 0 && Number.isFinite(tile.elevations[0]);
}

async function decodeWithCanvas(bytes: ArrayBuffer): Promise<DemTile> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const width = bitmap.width;
  const height = bitmap.height;
  if (width < 1 || height < 1) {
    bitmap.close();
    throw new Error("DEM bitmap decoded empty");
  }
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    bitmap.close();
    throw new Error("No 2D context for DEM decode");
  }
  ctx.drawImage(bitmap, 0, 0);
  const image = ctx.getImageData(0, 0, width, height);
  bitmap.close();
  const tile = elevationsFromRgba(image.data, width, height);
  if (!tileLooksValid(tile)) throw new Error("DEM decode produced invalid heights");
  const first = tile.elevations[0];
  let varied = false;
  for (let i = 1; i < Math.min(tile.elevations.length, 64); i++) {
    if (tile.elevations[i] !== first) {
      varied = true;
      break;
    }
  }
  if (!varied && first === -32768) throw new Error("DEM canvas readback was blank");
  return tile;
}

export async function decodeTerrariumPng(bytes: ArrayBuffer): Promise<DemTile> {
  if (typeof createImageBitmap === "function" && typeof OffscreenCanvas !== "undefined") {
    try {
      return await decodeWithCanvas(bytes);
    } catch {
      // Canvas decode is unreliable in some workers; PNG inflate is the fallback.
    }
  }
  const { decodePngRgbaAsync } = await import("./pngDecode.ts");
  const png = await decodePngRgbaAsync(new Uint8Array(bytes));
  const tile = elevationsFromRgba(png.data, png.width, png.height);
  if (!tileLooksValid(tile)) throw new Error("DEM PNG decode failed");
  return tile;
}
