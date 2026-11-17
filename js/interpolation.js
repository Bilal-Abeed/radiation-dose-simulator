/**
 * Piecewise-linear interpolation over a table of (x, y) points.
 *
 * Pure JavaScript with no dependencies, so it runs in the browser
 * and can be tested in Node. It never extrapolates: a query outside
 * the table range throws OutOfRangeError.
 */

export class OutOfRangeError extends Error {
  constructor(x, min, max) {
    super(`Value ${x} is outside the table range [${min}, ${max}].`);
    this.name = 'OutOfRangeError';
    this.x = x;
    this.min = min;
    this.max = max;
  }
}

/** Convert a number or numeric string (e.g. from CSV) to a finite number, or null. */
function toFiniteNumber(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export class LinearInterpolator {
  /** @type {Array<[number, number]>} points sorted by x */
  #points = [];

  /**
   * @param {Array<[number|string, number|string]>} points [x, y] pairs
   */
  constructor(points) {
    if (!Array.isArray(points) || points.length < 2) {
      throw new Error('At least two points are required.');
    }

    const parsed = points.map((point, index) => {
      if (!Array.isArray(point) || point.length !== 2) {
        throw new Error(`Point #${index} must be an [x, y] pair.`);
      }
      const x = toFiniteNumber(point[0]);
      const y = toFiniteNumber(point[1]);
      if (x === null || y === null) {
        throw new Error(`Point #${index} must contain finite numeric values.`);
      }
      return [x, y];
    });

    parsed.sort((a, b) => a[0] - b[0]);

    for (let i = 1; i < parsed.length; i++) {
      if (parsed[i][0] === parsed[i - 1][0]) {
        throw new Error(`Duplicate x value: ${parsed[i][0]}`);
      }
    }

    this.#points = parsed;
  }

  get minX() {
    return this.#points[0][0];
  }

  get maxX() {
    return this.#points[this.#points.length - 1][0];
  }

  /** @returns {Array<[number, number]>} a copy of the sorted points */
  get points() {
    return this.#points.map(([x, y]) => [x, y]);
  }

  /** True when x lies inside the table range (inclusive). */
  contains(x) {
    return Number.isFinite(x) && x >= this.minX && x <= this.maxX;
  }

  /**
   * @param {number} x
   * @returns {number}
   * @throws {OutOfRangeError} when x lies outside the table range
   */
  interpolate(x) {
    if (typeof x !== 'number' || !Number.isFinite(x)) {
      throw new TypeError('x must be a finite number.');
    }
    if (!this.contains(x)) {
      throw new OutOfRangeError(x, this.minX, this.maxX);
    }

    for (let i = 1; i < this.#points.length; i++) {
      const [x1, y1] = this.#points[i];
      if (x <= x1) {
        const [x0, y0] = this.#points[i - 1];
        const t = (x - x0) / (x1 - x0);
        return y0 + t * (y1 - y0);
      }
    }

    // Unreachable because of the range check above.
    return this.#points[this.#points.length - 1][1];
  }
}