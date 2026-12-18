"use strict";
// A small cross-project graph independent of the pinned study.
// Overlapping program closures, a same-name export, transfer through finally
// and a change to the shared callee all exercise the same cold comparison.
const conf = (...files) =>
  JSON.stringify({ compilerOptions: { strict: true }, files });
const pricing = `interface Pricing { cost(n: number): number; }
class Tariff implements Pricing { cost(n: number) { return 7 * n; } }
class Trial implements Pricing { cost(n: number) { return 0; } }
class Invoice {
  constructor(private readonly rules: Pricing) {}
  calculate(units: number) { return this.rules.cost(units); }
}
export function regular(units: number) { return new Invoice(new Tariff()).calculate(units); }
export function discounted(units: number) { return new Invoice(new Trial()).calculate(units); }
`;
const sources = {
  "alpha/tsconfig.json": conf(
    "estimate.ts",
    "rates.ts",
    "other.ts",
    "billing.ts",
  ),
  "beta/tsconfig.json": conf("reserve.ts", "../alpha/rates.ts"),
  "alpha/billing.ts": pricing,
  "alpha/estimate.ts":
    "import { quote } from './rates';\nexport async function estimate(n?: number) { try { if (!n) return 0; return await quote(n); } finally { audit(); } }\nfunction audit() {}\n",
  "alpha/rates.ts":
    "export async function quote(amount: number) { return amount * 3; }\n",
  "alpha/other.ts":
    "export function quote(amount: number) { return amount; }\n",
  "beta/reserve.ts":
    "import {quote as price} from '../alpha/rates';\nexport function reserve(items: number[]) { let total = 0; for (const n of items) { if (n < 0) continue; total += n; } return price(total); }\nexport const first = (values?: string[]) => values?.[0];\n",
};
const v2 = {
  ...sources,
  "alpha/rates.ts":
    "export async function quote(amount: number) { if (amount < 0) throw Error('amount'); return amount * 5; }\n",
};
const v3 = {
  ...v2,
  "beta/reserve.ts": sources["beta/reserve.ts"].replace(
    "../alpha/rates",
    "../alpha/other",
  ),
};
module.exports = {
  repository: "example/shipping",
  examples: [sources, v2, v3, sources],
  workspaceRoots: ["alpha", "beta"],
};
