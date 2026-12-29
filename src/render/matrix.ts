/** Column-major 4x4 product a * b in float64. */
export function multiply4(a: ArrayLike<number>, b: ArrayLike<number>): Float64Array {
  const out = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = sum;
    }
  }
  return out;
}

/** Clip-space position after the perspective divide. */
export function projectPoint(m: ArrayLike<number>, x: number, y: number, z: number): [number, number, number] {
  const row = (r: number) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
  const w = row(3);
  return [row(0) / w, row(1) / w, row(2) / w];
}
