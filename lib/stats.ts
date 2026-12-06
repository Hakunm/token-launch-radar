// Pure-TypeScript econometric & statistical primitives (Node 22 stdlib only).
// Implements Huber IRLS regression, Huber location, L2-regularized Logistic IRLS,
// empirical quantiles, AUC/Brier metrics, and deterministic FNV-1a placebo controls.

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function roundN(v: number, digits = 4): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

export function quantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = clamp(p, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (idx - lo);
}

/** Deterministic FNV-1a hash mapped to [-1, 1] for out-of-sample placebo negative controls. */
export function placeboNoise(key: string, seed: number): number {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h / 4294967295 - 0.5) * 2;
}

/** Robust Huber location estimator with MAD scale normalization. */
export function huberLocation(values: readonly number[], delta = 1.35): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  let mu = quantile(sorted, 0.5);
  const absDev = sorted.map((v) => Math.abs(v - mu)).sort((a, b) => a - b);
  const mad = Math.max(0.3, quantile(absDev, 0.5) * 1.4826);
  const thr = delta * mad;
  for (let iter = 0; iter < 18; iter++) {
    let sw = 0;
    let swx = 0;
    for (const v of values) {
      const d = Math.abs(v - mu);
      const w = d <= thr ? 1 : thr / d;
      sw += w;
      swx += w * v;
    }
    if (sw > 0) mu = swx / sw;
  }
  return mu;
}

/** Solves dense linear system A x = b via partial-pivoting Gauss-Jordan elimination. */
export function solveLinearSystem(A: number[][], b: number[]): number[] {
  const k = b.length;
  const aug = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < k; col++) {
    let piv = col;
    for (let r = col + 1; r < k; r++) {
      if (Math.abs(aug[r]![col]!) > Math.abs(aug[piv]![col]!)) piv = r;
    }
    [aug[col], aug[piv]] = [aug[piv]!, aug[col]!];
    const diag = aug[col]![col]!;
    const safeDiag = Math.abs(diag) < 1e-12 ? 1e-12 : diag;
    for (let c = col; c <= k; c++) aug[col]![c] = aug[col]![c]! / safeDiag;
    for (let r = 0; r < k; r++) {
      if (r === col) continue;
      const factor = aug[r]![col]!;
      for (let c = col; c <= k; c++) aug[r]![c] = aug[r]![c]! - factor * aug[col]![c]!;
    }
  }
  return aug.map((row) => row[k]!);
}

/** Weighted Ridge regression solver (intercept index 0 unpenalized). */
export function fitWeightedRidge(X: readonly number[][], y: readonly number[], w: readonly number[], ridge = 1e-4): number[] {
  const k = X[0]!.length;
  const A = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const b = new Array<number>(k).fill(0);
  for (let i = 0; i < X.length; i++) {
    const wi = w[i]!;
    const xi = X[i]!;
    const yi = y[i]!;
    for (let j = 0; j < k; j++) {
      b[j] = b[j]! + wi * xi[j]! * yi;
      for (let m = j; m < k; m++) {
        A[j]![m] = A[j]![m]! + wi * xi[j]! * xi[m]!;
      }
    }
  }
  for (let j = 0; j < k; j++) {
    for (let m = 0; m < j; m++) A[j]![m] = A[m]![j]!;
    if (j > 0) A[j]![j] = A[j]![j]! + ridge;
  }
  return solveLinearSystem(A, b);
}

/** Huber-IRLS multivariate regression with MAD scale and optional L2 regularization. */
export function fitHuberIRLS(
  X: readonly number[][],
  y: readonly number[],
  delta = 1.35,
  ridge = 1e-4,
  iters = 28
): { beta: number[]; residuals: number[]; mad: number } {
  const n = y.length;
  const w = new Array<number>(n).fill(1);
  let beta = fitWeightedRidge(X, y, w, ridge);
  let residuals = new Array<number>(n).fill(0);
  let mad = 1;
  for (let iter = 0; iter < iters; iter++) {
    residuals = y.map((yi, i) => yi - dot(X[i]!, beta));
    const abs = residuals.map(Math.abs).sort((a, b) => a - b);
    mad = Math.max(0.25, quantile(abs, 0.5) * 1.4826);
    const thr = delta * mad;
    for (let i = 0; i < n; i++) {
      const d = Math.abs(residuals[i]!);
      w[i] = d <= thr ? 1 : thr / d;
    }
    beta = fitWeightedRidge(X, y, w, ridge);
  }
  residuals = y.map((yi, i) => yi - dot(X[i]!, beta));
  return { beta, residuals, mad };
}

export function dot(a: readonly number[], b: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

export function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-clamp(z, -30, 30)));
}

/** L2-penalized Logistic Regression via Newton-Raphson IRLS (intercept unpenalized). */
export function fitLogisticIRLS(
  X: readonly number[][],
  y: readonly number[],
  ridge = 2.0,
  iters = 24
): number[] {
  const n = y.length;
  const k = X[0]!.length;
  const beta = new Array<number>(k).fill(0);
  for (let iter = 0; iter < iters; iter++) {
    const H = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    const g = new Array<number>(k).fill(0);
    for (let i = 0; i < n; i++) {
      const xi = X[i]!;
      const p = sigmoid(dot(xi, beta));
      const wi = Math.max(1e-6, p * (1 - p));
      const diff = y[i]! - p;
      for (let j = 0; j < k; j++) {
        g[j] = g[j]! + diff * xi[j]!;
        for (let m = j; m < k; m++) {
          H[j]![m] = H[j]![m]! + wi * xi[j]! * xi[m]!;
        }
      }
    }
    for (let j = 0; j < k; j++) {
      for (let m = 0; m < j; m++) H[j]![m] = H[m]![j]!;
      if (j > 0) {
        H[j]![j] = H[j]![j]! + ridge;
        g[j] = g[j]! - ridge * beta[j]!;
      }
    }
    const step = solveLinearSystem(H, g);
    let maxStep = 0;
    for (let j = 0; j < k; j++) {
      beta[j] = beta[j]! + step[j]!;
      maxStep = Math.max(maxStep, Math.abs(step[j]!));
    }
    if (maxStep < 1e-7) break;
  }
  return beta;
}

export function regressionMetrics(errors: readonly number[]): { mae: number; medae: number; rmse: number; multMed: number } {
  const abs = errors.map(Math.abs).sort((a, b) => a - b);
  const mae = abs.reduce((s, v) => s + v, 0) / Math.max(1, abs.length);
  const medae = quantile(abs, 0.5);
  const rmse = Math.sqrt(errors.reduce((s, v) => s + v * v, 0) / Math.max(1, errors.length));
  return { mae: roundN(mae, 4), medae: roundN(medae, 4), rmse: roundN(rmse, 4), multMed: roundN(Math.exp(medae), 2) };
}

export function binaryMetrics(y: readonly number[], probs: readonly number[]): { brier: number; logLoss: number; auc: number } {
  let brier = 0;
  let ll = 0;
  for (let i = 0; i < y.length; i++) {
    const yi = y[i]!;
    const p = clamp(probs[i]!, 1e-6, 1 - 1e-6);
    brier += (yi - p) ** 2;
    ll -= yi * Math.log(p) + (1 - yi) * Math.log(1 - p);
  }
  let concord = 0;
  let pairs = 0;
  for (let i = 0; i < y.length; i++) {
    if (y[i] !== 1) continue;
    for (let j = 0; j < y.length; j++) {
      if (y[j] !== 0) continue;
      pairs++;
      if (probs[i]! > probs[j]!) concord += 1;
      else if (probs[i]! === probs[j]!) concord += 0.5;
    }
  }
  return {
    brier: roundN(brier / Math.max(1, y.length), 4),
    logLoss: roundN(ll / Math.max(1, y.length), 4),
    auc: roundN(pairs > 0 ? concord / pairs : 0.5, 4),
  };
}
