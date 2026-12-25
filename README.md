# currency-converter-cli

A zero-dependency Node.js command-line tool to convert currencies, list
major exchange rates, and see which currency codes are supported. Rates
come from the free [Frankfurter API](https://frankfurter.dev) — no API
key, no signup, no `npm install` of anything.

## Overview

`currency-converter-cli` answers three everyday questions from the
terminal:

- **Convert** an amount between two currencies (`convert 100 USD EUR`).
- **List** the major-currency rates for a base currency (`rates USD`).
- **Discover** which codes are supported (`currencies`).

Every command can print human-readable text or machine-readable JSON
(`--json`), so the tool works both interactively and inside scripts.
Input is validated before any network call, and failures return clear
error messages with distinct exit codes.

## Features

- `convert <amount> <FROM> <TO>` — converts using the latest reference
  rate; codes are case-insensitive (`usd`, `Usd`, `USD` all work).
- `rates <BASE>` — major-currency rates (EUR, GBP, JPY, CHF, CAD, AUD,
  CNY, INR, KRW, BRL, ZAR, TRY, PLN, SEK, NOK) for 1 unit of the base.
- `currencies` — all supported ISO codes with their full names, sorted.
- `--json` flag on every command for scripting.
- Money formatting via `Intl.NumberFormat`, so each currency gets its
  correct symbol, grouping and fraction digits (e.g. JPY uses zero
  decimal places).
- Same-currency conversions (`convert 50 USD USD`) are answered locally
  without a network round-trip.
- Clear validation errors and exit codes: `0` success, `2`
  usage/validation error, `1` network/API error.
- 10-second request timeout; unsupported codes get a hint pointing at
  the `currencies` command.
- **Zero dependencies** — Node.js 18+ standard library only (global
  `fetch`, `Intl`, `node:test`).

## Tech stack & design decisions

- **Node.js 18+ (ES modules)** — the global `fetch` API removes the need
  for an HTTP client dependency, and `Intl.NumberFormat` handles money
  formatting correctly per currency.
- **Pure core + thin CLI.** All conversion math and validation live in
  `src/converter.js` as pure, synchronous functions (`convert`,
  `formatMoney`, `parseAmount`, `normalizeCurrencyCode`, `majorRates`).
  `src/cli.js` only parses arguments, fetches rates, and prints. This
  split means the logic that must be correct is unit-testable offline —
  the test suite never touches the network (CLI tests inject a fake
  `fetch`).
- **Unit rate + local math.** `convert` fetches the rate for 1 unit and
  multiplies locally in the pure core, rather than asking the API to
  convert the amount. The rate and the exact result are both shown, and
  `--json` exposes the unrounded result for further processing.
- **Strict amount parsing.** Amounts must be plain positive decimals
  (`100`, `19.99`, `.5`). Thousands separators, exponent notation, zero
  and negatives are rejected with a specific message instead of being
  silently misread.
- **Current API host.** The older `api.frankfurter.app` host now replies
  with a 301 redirect to `api.frankfurter.dev/v1` (verified 2026-12-25),
  so the tool calls `https://api.frankfurter.dev/v1` directly.

## Project structure

```
currency-converter-cli/
├── package.json            # bin entry, scripts, engines (Node >= 18)
├── src/
│   ├── cli.js              # argument parsing, API calls, output, exit codes
│   └── converter.js        # pure core: convert, formatMoney, validation
├── test/
│   └── converter.test.js   # offline unit tests (node:test, fake fetch)
├── README.md
└── LICENSE                 # MIT
```

## Getting started

Requirements: Node.js 18 or newer. There is nothing to install.

```bash
git clone https://github.com/bgp0/currency-converter-cli.git
cd currency-converter-cli

node src/cli.js --help
node src/cli.js convert 100 USD EUR
```

Optionally, link it as a global `currency-converter` command:

```bash
npm link
currency-converter convert 100 USD EUR
```

## Usage

The outputs below are real runs captured on 2026-12-25 (ECB reference
rates dated 2026-12-24). Your numbers will differ as rates move.

### Convert

```bash
$ node src/cli.js convert 100 USD EUR
$100.00 = €93.50
Rate: 1 USD = 0.93502 EUR  (ECB reference rate, 2026-12-24)
```

```bash
$ node src/cli.js convert 100 USD EUR --json
{
  "amount": 100,
  "from": "USD",
  "to": "EUR",
  "rate": 0.93502,
  "result": 93.502,
  "date": "2026-12-24"
}
```

### Major rates for a base currency

```bash
$ node src/cli.js rates USD
Major rates for 1 USD  (ECB reference rates, 2026-12-24)
  EUR  0.93502
  GBP  0.78278
  JPY  161.95
  CHF  0.8648
  CAD  1.4364
  AUD  1.5345
  CNY  6.6791
  INR  92.89
  KRW  1334.75
  BRL  5.6492
  ZAR  17.7504
  TRY  51.604
  PLN  4.1368
  SEK  10.5077
  NOK  9.971
```

### Supported currencies

```bash
$ node src/cli.js currencies
Supported currencies (30):
  AUD  Australian Dollar
  BRL  Brazilian Real
  CAD  Canadian Dollar
  CHF  Swiss Franc
  CNY  Chinese Renminbi Yuan
  CZK  Czech Koruna
  DKK  Danish Krone
  ...
```

### Errors and exit codes

```bash
$ node src/cli.js convert -5 USD EUR
Error: invalid amount "-5": expected a positive number like 100 or 19.99
# exit code 2

$ node src/cli.js convert 100 USD XXX
Error: Frankfurter API returned HTTP 404: not found. One of the currency codes may be unsupported — run `currencies` to see the supported list.
# exit code 1
```

| Exit code | Meaning                                   |
| --------- | ----------------------------------------- |
| `0`       | Success                                   |
| `2`       | Usage or input-validation error           |
| `1`       | Network failure or API error              |

## API note & rates disclaimer

Rates are fetched from the [Frankfurter API](https://frankfurter.dev)
(`https://api.frankfurter.dev/v1/latest` and `/currencies`), a free,
keyless API that republishes **European Central Bank (ECB) daily
reference rates**. ECB reference rates are published on business days
for information purposes; they are not transaction rates. The rate you
actually get from a bank, card or exchange office will differ. **Do not
use this tool for trading or financial decisions.**

Supported currencies are the ~30 codes covered by the ECB reference
list; run `currencies` for the current set.

## Testing

```bash
npm test
```

Runs the `node:test` suite (21 tests): conversion math, money
formatting (including zero-decimal JPY), code/amount validation,
major-rate selection, argument parsing, and CLI behaviour against an
injected fake `fetch`. No test needs network access.

## Roadmap

- [ ] Historical rates (`convert --date 2026-01-15 100 USD EUR`) using
      Frankfurter's dated endpoint.
- [ ] Convert to several targets at once (`convert 100 USD EUR,GBP,JPY`).
- [ ] Optional `--locale` flag for number formatting.
- [ ] Short-lived on-disk rate cache for repeated offline use.

## License

[MIT](LICENSE) © 2026 Hassan El-Rowiny
