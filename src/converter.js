/**
 * converter.js — pure core of currency-converter-cli.
 *
 * Everything in this module is synchronous, deterministic and free of
 * network or filesystem access, so it can be unit-tested offline.
 * The CLI layer (cli.js) is responsible for fetching rates and printing.
 */

/** Currencies shown by the `rates` command, in display order. */
export const MAJOR_CURRENCIES = [
  "USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "CNY",
  "INR", "KRW", "BRL", "ZAR", "TRY", "PLN", "SEK", "NOK",
];

/**
 * Convert an amount at a given exchange rate.
 *
 * @param {number} amount - Amount in the source currency. Must be a
 *   finite, non-negative number.
 * @param {number} rate - Units of target currency per 1 unit of source.
 *   Must be a finite, positive number.
 * @returns {number} The converted amount (unrounded; format for display
 *   with {@link formatMoney}).
 * @throws {TypeError} If either argument is not a finite number.
 * @throws {RangeError} If amount is negative or rate is not positive.
 */
export function convert(amount, rate) {
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    throw new TypeError(`amount must be a finite number, got: ${amount}`);
  }
  if (typeof rate !== "number" || !Number.isFinite(rate)) {
    throw new TypeError(`rate must be a finite number, got: ${rate}`);
  }
  if (amount < 0) {
    throw new RangeError(`amount must not be negative, got: ${amount}`);
  }
  if (rate <= 0) {
    throw new RangeError(`rate must be positive, got: ${rate}`);
  }
  return amount * rate;
}

/**
 * Format an amount as money in a given currency using Intl.NumberFormat,
 * which applies the currency's own fraction digits (e.g. JPY and KRW use
 * zero decimal places, most others use two).
 *
 * @param {number} amount - Finite amount to format.
 * @param {string} currency - ISO 4217 code, e.g. "USD".
 * @param {string} [locale="en-US"] - BCP 47 locale for grouping/symbols.
 * @returns {string} e.g. "$1,234.50", "€93.50", "¥16,195".
 * @throws {TypeError} If amount is not finite.
 * @throws {RangeError} If currency is not a valid code (from Intl).
 */
export function formatMoney(amount, currency, locale = "en-US") {
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    throw new TypeError(`amount must be a finite number, got: ${amount}`);
  }
  const code = normalizeCurrencyCode(currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: code,
  }).format(amount);
}

/**
 * Normalize and validate a currency code: trims, upper-cases, and requires
 * exactly three ASCII letters (ISO 4217 shape). This checks the *shape*
 * only — whether the code is actually supported is decided by the API
 * (see the `currencies` command).
 *
 * @param {string} code - Raw user input, e.g. " usd ".
 * @returns {string} Normalized code, e.g. "USD".
 * @throws {TypeError} If code is not a string.
 * @throws {RangeError} If the normalized code is not three letters.
 */
export function normalizeCurrencyCode(code) {
  if (typeof code !== "string") {
    throw new TypeError(`currency code must be a string, got: ${typeof code}`);
  }
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new RangeError(
      `invalid currency code "${code}": expected a 3-letter ISO code like USD, EUR or JPY`
    );
  }
  return normalized;
}

/**
 * Parse and validate a user-supplied amount string.
 *
 * Accepts plain decimal notation ("100", "19.99", ".5"). Rejects empty
 * strings, thousands separators, exponent notation, zero and negatives —
 * a conversion amount must be greater than zero.
 *
 * @param {string} input - Raw user input.
 * @returns {number} The parsed positive amount.
 * @throws {TypeError} If input is not a string.
 * @throws {RangeError} If input is not a positive decimal amount.
 */
export function parseAmount(input) {
  if (typeof input !== "string") {
    throw new TypeError(`amount must be a string, got: ${typeof input}`);
  }
  const trimmed = input.trim();
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(trimmed)) {
    throw new RangeError(
      `invalid amount "${input}": expected a positive number like 100 or 19.99`
    );
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`amount must be greater than zero, got: "${input}"`);
  }
  return value;
}

/**
 * Pick the major-currency rates out of a full rates object, preserving
 * MAJOR_CURRENCIES display order and skipping the base currency itself
 * and any code the API did not return.
 *
 * @param {Record<string, number>} rates - Rates keyed by currency code.
 * @param {string} base - Base currency code to exclude.
 * @returns {Array<{code: string, rate: number}>} Ordered major rates.
 */
export function majorRates(rates, base) {
  const normalizedBase = normalizeCurrencyCode(base);
  return MAJOR_CURRENCIES
    .filter((code) => code !== normalizedBase && typeof rates?.[code] === "number")
    .map((code) => ({ code, rate: rates[code] }));
}
