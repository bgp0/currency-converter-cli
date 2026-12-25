#!/usr/bin/env node
/**
 * cli.js — thin command-line layer for currency-converter-cli.
 *
 * Responsibilities: parse arguments, validate input (via converter.js),
 * fetch rates from the Frankfurter API with the global fetch (Node 18+),
 * and print human-readable or --json output. All conversion math lives
 * in the pure core (converter.js) so it can be tested offline.
 *
 * Exit codes: 0 = success, 2 = usage/validation error,
 *             1 = network or API error.
 */

import { fileURLToPath } from "node:url";
import {
  convert,
  formatMoney,
  majorRates,
  normalizeCurrencyCode,
  parseAmount,
} from "./converter.js";

/**
 * Frankfurter API base URL. The older https://api.frankfurter.app host
 * now replies with a 301 redirect to https://api.frankfurter.dev/v1
 * (verified 2026-12-25), so this tool calls the current host directly.
 * No API key is required.
 */
export const API_BASE = "https://api.frankfurter.dev/v1";

const REQUEST_TIMEOUT_MS = 10_000;

export const HELP = `currency-converter — convert currencies with ECB reference rates

Usage:
  currency-converter convert <amount> <FROM> <TO> [--json]
  currency-converter rates <BASE> [--json]
  currency-converter currencies [--json]
  currency-converter --help

Commands:
  convert <amount> <FROM> <TO>  Convert an amount between two currencies
                                (3-letter ISO codes, e.g. USD, EUR, JPY)
  rates <BASE>                  List major-currency rates for 1 unit of BASE
  currencies                    List all supported currency codes and names

Options:
  --json                        Print machine-readable JSON instead of text
  -h, --help                    Show this help

Examples:
  currency-converter convert 100 USD EUR
  currency-converter convert 19.99 eur gbp --json
  currency-converter rates USD
  currency-converter currencies

Rates come from the Frankfurter API (European Central Bank reference
rates, updated on business days). They are indicative only — not for
trading or financial decisions.

Exit codes: 0 success, 2 usage/validation error, 1 network/API error.`;

/** Error carrying the process exit code the CLI should return. */
export class CliError extends Error {
  constructor(message, exitCode) {
    super(message);
    this.name = "CliError";
    this.exitCode = exitCode;
  }
}

/**
 * Parse argv (without node/script) into a command object.
 * Pure and exported for testing.
 *
 * @param {string[]} argv
 * @returns {{command: string, args: string[], json: boolean}}
 * @throws {CliError} With exit code 2 on unknown flags/commands.
 */
export function parseArgs(argv) {
  const json = argv.includes("--json");
  const rest = argv.filter((arg) => arg !== "--json");

  if (rest.length === 0 || rest[0] === "--help" || rest[0] === "-h" || rest[0] === "help") {
    return { command: "help", args: [], json };
  }

  const [command, ...args] = rest;
  // A leading "-<digit>" is left through so amount validation can reject
  // it with a precise message instead of a generic unknown-option error.
  const unknownFlag = args.find((arg) => arg.startsWith("-") && !/^-\d/.test(arg));
  if (unknownFlag) {
    throw new CliError(`unknown option "${unknownFlag}". Run with --help for usage.`, 2);
  }
  if (!["convert", "rates", "currencies"].includes(command)) {
    throw new CliError(
      `unknown command "${command}". Expected: convert, rates, currencies. Run with --help for usage.`,
      2
    );
  }
  return { command, args, json };
}

/**
 * Fetch JSON from the Frankfurter API with a timeout.
 * @param {string} path - Path + query, e.g. "/latest?from=USD&to=EUR".
 * @param {typeof fetch} [fetchImpl] - Injectable for testing.
 * @returns {Promise<object>} Parsed JSON body.
 * @throws {CliError} With exit code 1 on network failure, timeout,
 *   non-2xx status, or a malformed body.
 */
export async function fetchJson(path, fetchImpl = fetch) {
  let response;
  try {
    response = await fetchImpl(`${API_BASE}${path}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const reason =
      error?.name === "TimeoutError" || error?.name === "AbortError"
        ? `request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`
        : error?.message ?? String(error);
    throw new CliError(`could not reach the Frankfurter API (${reason}). Check your connection and try again.`, 1);
  }

  if (!response.ok) {
    // Frankfurter returns 404 with a JSON message for unsupported codes.
    let detail = "";
    try {
      const body = await response.json();
      if (body?.message) detail = `: ${body.message}`;
    } catch {
      /* body was not JSON — status alone is enough */
    }
    const hint =
      response.status === 404
        ? " One of the currency codes may be unsupported — run `currencies` to see the supported list."
        : "";
    throw new CliError(`Frankfurter API returned HTTP ${response.status}${detail}.${hint}`, 1);
  }

  try {
    return await response.json();
  } catch {
    throw new CliError("Frankfurter API returned a malformed (non-JSON) response.", 1);
  }
}

async function commandConvert(args, json, fetchImpl) {
  if (args.length !== 3) {
    throw new CliError(
      "usage: currency-converter convert <amount> <FROM> <TO> [--json]  (e.g. convert 100 USD EUR)",
      2
    );
  }
  let amount, from, to;
  try {
    amount = parseAmount(args[0]);
    from = normalizeCurrencyCode(args[1]);
    to = normalizeCurrencyCode(args[2]);
  } catch (error) {
    throw new CliError(error.message, 2);
  }

  let rate, date;
  if (from === to) {
    // Same-currency conversion needs no network round-trip.
    rate = 1;
    date = null;
  } else {
    // Fetch the unit rate and do the multiplication locally in the pure
    // core, instead of asking the API to convert the amount itself.
    const data = await fetchJson(`/latest?amount=1&from=${from}&to=${to}`, fetchImpl);
    rate = data?.rates?.[to];
    date = data?.date ?? null;
    if (typeof rate !== "number" || !Number.isFinite(rate)) {
      throw new CliError(
        `Frankfurter API did not return a ${from} -> ${to} rate. Run \`currencies\` to see supported codes.`,
        1
      );
    }
  }

  const result = convert(amount, rate);

  if (json) {
    console.log(JSON.stringify({ amount, from, to, rate, result, date }, null, 2));
  } else {
    console.log(`${formatMoney(amount, from)} = ${formatMoney(result, to)}`);
    console.log(`Rate: 1 ${from} = ${rate} ${to}${date ? `  (ECB reference rate, ${date})` : ""}`);
  }
  return 0;
}

async function commandRates(args, json, fetchImpl) {
  if (args.length !== 1) {
    throw new CliError("usage: currency-converter rates <BASE> [--json]  (e.g. rates USD)", 2);
  }
  let base;
  try {
    base = normalizeCurrencyCode(args[0]);
  } catch (error) {
    throw new CliError(error.message, 2);
  }

  const data = await fetchJson(`/latest?amount=1&from=${base}`, fetchImpl);
  if (!data?.rates || typeof data.rates !== "object") {
    throw new CliError(`Frankfurter API did not return rates for base ${base}.`, 1);
  }
  const rows = majorRates(data.rates, base);
  const date = data.date ?? null;

  if (json) {
    console.log(
      JSON.stringify(
        { base, date, rates: Object.fromEntries(rows.map(({ code, rate }) => [code, rate])) },
        null,
        2
      )
    );
  } else {
    console.log(`Major rates for 1 ${base}${date ? `  (ECB reference rates, ${date})` : ""}`);
    for (const { code, rate } of rows) {
      console.log(`  ${code}  ${rate}`);
    }
  }
  return 0;
}

async function commandCurrencies(args, json, fetchImpl) {
  if (args.length !== 0) {
    throw new CliError("usage: currency-converter currencies [--json]", 2);
  }
  const data = await fetchJson("/currencies", fetchImpl);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new CliError("Frankfurter API returned an unexpected currencies payload.", 1);
  }
  const entries = Object.entries(data).sort(([a], [b]) => a.localeCompare(b));

  if (json) {
    console.log(JSON.stringify(Object.fromEntries(entries), null, 2));
  } else {
    console.log(`Supported currencies (${entries.length}):`);
    for (const [code, name] of entries) {
      console.log(`  ${code}  ${name}`);
    }
  }
  return 0;
}

/**
 * Run the CLI.
 * @param {string[]} argv - Arguments without node/script.
 * @param {typeof fetch} [fetchImpl] - Injectable for testing.
 * @returns {Promise<number>} Process exit code.
 */
export async function main(argv, fetchImpl = fetch) {
  try {
    const { command, args, json } = parseArgs(argv);
    switch (command) {
      case "help":
        console.log(HELP);
        return 0;
      case "convert":
        return await commandConvert(args, json, fetchImpl);
      case "rates":
        return await commandRates(args, json, fetchImpl);
      case "currencies":
        return await commandCurrencies(args, json, fetchImpl);
      default:
        throw new CliError(`unknown command "${command}"`, 2);
    }
  } catch (error) {
    if (error instanceof CliError) {
      console.error(`Error: ${error.message}`);
      return error.exitCode;
    }
    console.error(`Error: ${error?.message ?? String(error)}`);
    return 1;
  }
}

// Only run when executed directly, so tests can import parseArgs/main.
const isDirectRun =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun) {
  process.exitCode = await main(process.argv.slice(2));
}
