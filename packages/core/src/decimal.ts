/**
 * Exact decimal string -> scaled integer, truncating toward zero. Accepts exponent notation.
 * Negative or non-numeric input is rejected: no price, reserve or share can be negative.
 */
export function decimalToScaled(input: string, scale: number): bigint {
  const m = /^\s*(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?\s*$/.exec(input);
  if (!m || (!m[1] && !m[2])) throw new Error(`not a non-negative decimal: ${JSON.stringify(input)}`);
  const whole = m[1] ?? "";
  const frac = m[2] ?? "";
  const shift = scale + Number(m[3] ?? 0) - frac.length;
  const digits = BigInt(whole + frac || "0");
  if (shift >= 0) return digits * 10n ** BigInt(shift);
  return digits / 10n ** BigInt(-shift);
}

/** Integer -> fixed decimal string, for display of micro units. */
export function scaledToDecimal(value: bigint, scale: number): string {
  const s = value.toString().padStart(scale + 1, "0");
  if (scale === 0) return s;
  return `${s.slice(0, -scale)}.${s.slice(-scale)}`;
}
