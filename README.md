# ResumeFlow — job application autofill for India

Fill once, apply everywhere. ResumeFlow is a Chrome + Firefox extension that fills job application forms from a profile you keep in its settings page: Naukri, LinkedIn, Workday, Greenhouse, Lever, campus portals and company career sites.

- **Works without AI.** Names, contact, address, 10th/12th/graduation marks, CTC, notice period, experience, skills and common screening questions are matched by rules. No API key needed.
- **AI only for the leftovers.** Open-ended questions ("Why do you want to join us?") go to the AI provider you choose, in one request per form. Options: Groq, OpenAI, Anthropic (Claude), OpenRouter, Gemini, or a model running on your own laptop (Ollama / LM Studio / any OpenAI-compatible server).
- **Learns your answers.** Type an answer once, press ☆ or *Save my answers*, and similar questions on other sites are filled from it.
- **You stay in control.** It never overwrites what is already filled, never touches passwords / OTP / Aadhaar / PAN / bank fields, highlights every change, and has per-field and *Undo all*.
- **Private.** Everything is stored only in your browser. Category, PwD, date of birth, parents' names, address, phone and email are never sent to AI.

## Install (load unpacked)

```bash
npm run build
```

This creates `dist/chrome` and `dist/firefox` (Node 18+, no other dependencies).

**Chrome / Edge / Brave:** open `chrome://extensions`, turn on *Developer mode*, click *Load unpacked* and choose `dist/chrome`.

**Firefox (140+):** open `about:debugging#/runtime/this-firefox`, click *Load Temporary Add-on…* and pick `dist/firefox/manifest.json`. Temporary add-ons are removed when Firefox restarts. For a permanent install, sign the zip from `npm run package` on addons.mozilla.org (it can be unlisted and private).

The settings page opens automatically after install. If you used ResumeFlow v2, your data and Groq key are migrated automatically.

## Use

1. **Settings → fill your profile.** The bar at the top shows how complete it is; fields marked • are asked by most companies. Upload your resume PDF so upload fields get it automatically.
2. **Open a job application** and click the ResumeFlow icon → **Autofill this page**, or press **Alt+Shift+F**.
3. **Review the panel** (bottom right). It shows:
   - **Needs you:** questions it couldn't answer. Click one to jump to it.
   - **Filled:** every value it set and where the value came from (profile / saved answer / AI). ↺ undoes a single field.
4. **Multi-step forms:** after you click *Next* on the site, press **Fill again** in the panel (or the shortcut).
5. **Save my answers** stores what you typed for leftover questions, so you never type them again.

Colour key on the page: green = from your profile, cyan = saved answer, violet = AI, amber = needs you.

## AI providers

All optional. Choose one in **Settings → AI provider**, then click **Test connection**.

| Provider | Key | Notes |
|---|---|---|
| Off | — | Rules + saved answers only |
| Groq | [console.groq.com/keys](https://console.groq.com/keys) | Free tier, very fast |
| OpenAI | [platform.openai.com](https://platform.openai.com/api-keys) | |
| Anthropic (Claude) | [console.anthropic.com](https://console.anthropic.com/settings/keys) | Default `claude-opus-5-5`; `claude-haiku-5-5` is much cheaper |
| OpenRouter | [openrouter.ai/keys](https://openrouter.ai/keys) | Many models, one key |
| Google Gemini | [aistudio.google.com](https://aistudio.google.com/apikey) | |
| Ollama / LM Studio | none | Runs on your laptop, see [docs/LOCAL_MODELS.md](docs/LOCAL_MODELS.md) |
| Custom | optional | Any OpenAI-compatible `/v1` server (llama.cpp, vLLM, Jan, LocalAI…) |

**Load models** lists the models your key or local server offers, so you are not stuck if a default model is retired.

## How filling works

```
scan page (incl. iframes + shadow DOM)
  → rules: label / name / autocomplete / section heading → profile value, formatted for the field
       (dd/mm/yyyy vs date input, ₹ vs LPA vs monthly, 10-digit vs +91, CTC & notice-period ranges, 10th/12th/UG/PG context…)
  → saved answers (similar question text)
  → AI, one batched request, only for real questions still open
  → anything left is listed under "Needs you"
```

Values are set the way a person typing would set them (native setters + input/change/blur events), so React, Angular and Vue forms keep them. Custom dropdowns (react-select, Workday-style buttons, ARIA comboboxes) are opened, searched and clicked like a user would.

## Develop

```
src/
  common/    api.js (browser shim) · profile.js (schema, storage, migration) · providers.js (AI) · ui.css
  content/   matcher.js (pure matching logic) · dom.js (scan + fill) · panel.js (on-page UI) · main.js (pipeline)
  background/background.js   injection into all frames, AI calls, keyboard shortcut
  popup/  options/
scripts/build.mjs           writes dist/chrome (MV3 service worker) and dist/firefox (MV3 event page)
tests/unit/                 node --test, no browser needed
tests/e2e/run.mjs           loads dist/chrome in Playwright Chromium and fills tests/fixtures/*.html
```

```bash
npm test             # unit tests (matcher, formatting, migration, AI JSON parsing)
npm run test:e2e     # real extension in Chromium (one-time: npm i && npx playwright install chromium)
npm run package      # dist/resumeflow-{chrome,firefox}-<version>.zip
```

To teach ResumeFlow a new kind of field, add a rule to `RULES` in `src/content/matcher.js` (and a value in `resolve()` if it needs formatting), plus a test case in `tests/unit/classify.test.mjs`. The profile form is generated from `SECTIONS` in `src/common/profile.js`, so new profile fields only need to be added there.

## Limits

- CAPTCHAs, logins, OTPs and declarations are always left to you.
- Sites that build forms from canvas or unusual widgets may need a few manual fields. They show up under *Needs you*, and saved answers cover them next time.
- Always review before submitting. ResumeFlow never clicks *Submit*.

## License

MIT
