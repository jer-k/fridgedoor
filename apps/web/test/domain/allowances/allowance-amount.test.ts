import { expect, it } from "@effect/vitest";
import { allowanceAmount, parseAllowanceAmount } from "#domain/allowances/allowance-amount";

it("parses rates exactly in hundredths and uses two digits throughout", () => {
  expect(parseAllowanceAmount("2,50")).toBe(250);
  expect(parseAllowanceAmount("2.50")).toBe(250);
  expect(parseAllowanceAmount("2.5")).toBe(250);
  expect(parseAllowanceAmount("2")).toBe(200);
  expect(parseAllowanceAmount("0.29")).toBe(29);
  expect(parseAllowanceAmount("21474836.47")).toBe(2147483647);
  expect(allowanceAmount(-250)).toBe("−2.50");
  expect(allowanceAmount(0)).toBe("0.00");
  expect(allowanceAmount(Number.MAX_SAFE_INTEGER)).toBe("90071992547409.91");
});

it("rejects amounts outside the range and values with ambiguous or excess precision", () => {
  for (const value of ["", "-1.00", "2,500", "2,5.0", "1,000.00", "2.501", "1e2", "21474836.48"]) {
    expect(parseAllowanceAmount(value)).toBeUndefined();
  }
});
