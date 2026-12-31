const maximumMinor = 2_147_483_647;

/** Parse a nonnegative amount with up to two decimal places as integer hundredths. */
export function parseAllowanceAmount(value: string): number | undefined {
  const match = /^(\d{1,8})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  const whole = match?.[1];

  if (whole === undefined) return undefined;

  const minor = Number(whole + (match?.[2] ?? "").padEnd(2, "0"));

  return minor <= maximumMinor ? minor : undefined;
}

/** Format signed integer hundredths exactly in the household's two-decimal notation. */
export function allowanceAmount(minor: number): string {
  const amount = String(Math.abs(minor)).padStart(3, "0");
  const sign = minor < 0 ? "−" : "";

  return `${sign}${amount.slice(0, -2)}.${amount.slice(-2)}`;
}
