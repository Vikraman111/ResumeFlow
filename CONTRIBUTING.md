# Contributing to ResumeFlow

## Setup

```bash
npm install                      # only dev tooling (Playwright) — the extension has no runtime dependencies
npx playwright install chromium  # once, for end-to-end tests
npm run build                    # dist/chrome + dist/firefox
```

Load `dist/chrome` via `chrome://extensions` → *Load unpacked*, or `dist/firefox/manifest.json` via `about:debugging` → *Load Temporary Add-on*. Re-run `npm run build` and reload the extension after editing `src/`.

## Where things live

| Change | File |
|---|---|
| A field isn't recognised / is mapped wrong | `RULES` in `src/content/matcher.js` + a case in `tests/unit/classify.test.mjs` |
| A value is formatted wrong (dates, CTC, phone, ranges) | `resolve()` / `matchOption()` in `src/content/matcher.js` + `tests/unit/resolve.test.mjs` |
| A widget doesn't get filled (custom dropdown, shadow DOM…) | `src/content/dom.js` + a fixture in `tests/fixtures/` and a check in `tests/e2e/run.mjs` |
| New profile field | `SECTIONS` / `defaults()` in `src/common/profile.js` (the settings form is generated from it) |
| New AI provider | `PROVIDERS` in `src/common/providers.js` |

## Before you send changes

```bash
npm test
npm run test:e2e
```

Both must pass. Keep `src/` free of build steps and third-party code — it is loaded directly by the browser.

## Rules for the fill engine

- Never fill passwords, OTPs, CAPTCHAs, government IDs or bank details, and never click submit.
- Never overwrite a value that is already present unless the user turned on *Overwrite*.
- Never send category, PwD, date of birth, parents' names, address, phone or email to an AI provider.
- Prefer a deterministic rule over AI whenever the answer is in the profile.
