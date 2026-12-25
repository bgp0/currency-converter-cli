/**
 * Offline unit tests for the pure core (converter.js) plus the CLI's
 * argument parsing. No test in this file touches the network: the CLI
 * tests inject a fake fetch implementation into main().
 *
 * Run with: npm test   (node --test)
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  MAJOR_CURRENCIES,
  convert,
  formatMoney,
  majorRates,
  normalizeCurrencyCode,
  parseAmount,
} from "../src/converter.js";
import { main, parseArgs } from "../src/cli.js";

describe("convert", () => {
  it("multiplies amount by rate", () => {
    assert.equal(convert(100, 0.93502), 93.502);
    assert.equal(convert(1, 161.95), 161.95);
  });

  it("handles zero amount and identity rate", () => {
    assert.equal(convert(0, 0.93502), 0);
    assert.equal(convert(42.5, 1), 42.5);
  });

  it("rejects negative amounts and non-positive rates", () => {
    assert.throws(() => convert(-1, 0.9), RangeError);
    assert.throws(() => convert(100, 0), RangeError);
    assert.throws(() => convert(100, -0.9), RangeError);
  });

  it("rejects non-finite or non-number inputs", () => {
    assert.throws(() => convert("100", 0.9), TypeError);
    assert.throws(() => convert(100, Number.NaN), TypeError);
    assert.throws(() => convert(Number.POSITIVE_INFINITY, 0.9), TypeError);
  });
});

describe("formatMoney", () => {
  it("formats with symbol, grouping and two decimals for USD/EUR", () => {
    assert.equal(formatMoney(1234.5, "USD"), "$1,234.50");
    assert.equal(formatMoney(93.502, "EUR"), "€93.50");
  });

  it("uses zero fraction digits for JPY", () => {
    assert.equal(formatMoney(16195, "JPY"), "¥16,195");
  });

  it("accepts lower-case codes and rejects invalid input", () => {
    assert.equal(formatMoney(10, "usd"), "$10.00");
    assert.throws(() => formatMoney(Number.NaN, "USD"), TypeError);
    assert.throws(() => formatMoney(10, "US"), RangeError);
  });
});

describe("normalizeCurrencyCode", () => {
  it("trims and upper-cases valid codes", () => {
    assert.equal(normalizeCurrencyCode(" usd "), "USD");
    assert.equal(normalizeCurrencyCode("Eur"), "EUR");
  });

  it("rejects malformed codes", () => {
    for (const bad of ["", "US", "USDD", "U1D", "us d", "$US"]) {
      assert.throws(() => normalizeCurrencyCode(bad), RangeError, bad);
    }
    assert.throws(() => normalizeCurrencyCode(42), TypeError);
  });
});

describe("parseAmount", () => {
  it("parses plain positive decimals", () => {
    assert.equal(parseAmount("100"), 100);
    assert.equal(parseAmount("19.99"), 19.99);
    assert.equal(parseAmount(".5"), 0.5);
    assert.equal(parseAmount(" 250 "), 250);
  });

  it("rejects zero, negatives and non-decimal formats", () => {
    for (const bad of ["", "0", "0.00", "-5", "1,000", "1e3", "abc", "1.2.3", "$100"]) {
      assert.throws(() => parseAmount(bad), RangeError, bad);
    }
    assert.throws(() => parseAmount(100), TypeError);
  });
});

describe("majorRates", () => {
  it("keeps display order, skips the base and missing codes", () => {
    const rates = { EUR: 0.93502, JPY: 161.95, USD: 1, GBP: 0.78278 };
    assert.deepEqual(majorRates(rates, "USD"), [
      { code: "EUR", rate: 0.93502 },
      { code: "GBP", rate: 0.78278 },
      { code: "JPY", rate: 161.95 },
    ]);
  });

  it("returns an empty list for empty/missing rates", () => {
    assert.deepEqual(majorRates({}, "USD"), []);
    assert.deepEqual(majorRates(undefined, "USD"), []);
    assert.ok(MAJOR_CURRENCIES.includes("USD"));
  });
});

describe("parseArgs", () => {
  it("parses commands and the --json flag in any position", () => {
    assert.deepEqual(parseArgs(["convert", "100", "USD", "EUR"]), {
      command: "convert",
      args: ["100", "USD", "EUR"],
      json: false,
    });
    assert.deepEqual(parseArgs(["--json", "rates", "USD"]), {
      command: "rates",
      args: ["USD"],
      json: true,
    });
  });

  it("treats no args and --help as help", () => {
    assert.equal(parseArgs([]).command, "help");
    assert.equal(parseArgs(["--help"]).command, "help");
    assert.equal(parseArgs(["-h"]).command, "help");
  });

  it("rejects unknown commands and flags with exit code 2", () => {
    assert.throws(() => parseArgs(["bogus"]), (e) => e.exitCode === 2);
    assert.throws(() => parseArgs(["rates", "USD", "--verbose"]), (e) => e.exitCode === 2);
  });
});

describe("main (fake fetch, offline)", () => {
  const fakeFetch = async (url) => ({
    ok: true,
    status: 200,
    json: async () =>
      url.includes("/currencies")
        ? { USD: "United States Dollar", EUR: "Euro" }
        : { amount: 1, base: "USD", date: "2026-12-24", rates: { EUR: 0.93502 } },
  });

  it("convert succeeds against the injected fetch", async () => {
    assert.equal(await main(["convert", "100", "USD", "EUR"], fakeFetch), 0);
  });

  it("same-currency convert needs no fetch at all", async () => {
    const explodingFetch = async () => {
      throw new Error("network must not be called");
    };
    assert.equal(await main(["convert", "50", "USD", "usd"], explodingFetch), 0);
  });

  it("validation errors return exit code 2", async () => {
    assert.equal(await main(["convert", "-5", "USD", "EUR"], fakeFetch), 2);
    assert.equal(await main(["convert", "100", "US", "EUR"], fakeFetch), 2);
    assert.equal(await main(["convert", "100", "USD"], fakeFetch), 2);
    assert.equal(await main(["rates"], fakeFetch), 2);
  });

  it("network failures return exit code 1", async () => {
    const failingFetch = async () => {
      throw new Error("socket hang up");
    };
    assert.equal(await main(["convert", "100", "USD", "EUR"], failingFetch), 1);
  });

  it("currencies succeeds against the injected fetch", async () => {
    assert.equal(await main(["currencies", "--json"], fakeFetch), 0);
  });
});
