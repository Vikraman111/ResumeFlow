# ResumeFlow: job application autofill for India

Fill once, apply everywhere. ResumeFlow is a Chrome and Firefox extension that fills job application forms from a profile you keep in its settings page. It works on Naukri-style portals, Workday, Greenhouse, Lever, Darwinbox/Keka-style Angular forms, campus portals and company career pages.

| Popup | Review panel on a form | Settings |
|---|---|---|
| ![Popup](docs/images/popup-light.png) | ![Review panel](docs/images/panel-dark.png) | ![Settings](docs/images/options-light.png) |

**New here?** Follow [SETUP.md](SETUP.md). **Curious how it works?** See the diagrams in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

- **Set up in a minute.** Drop in your resume PDF. ResumeFlow reads it, either on your computer or with AI, and fills your profile. It also attaches the PDF to every "upload resume" field.
- **Works without AI.** Rules fill most fields:
  - name, contact and address
  - Class 10, Class 12, UG and PG marks
  - CTC and its ranges, notice period and experience
  - skills and the usual screening questions

  Values are formatted the way each form expects (DD/MM/YYYY or a date picker, ₹ or LPA, +91 or 10 digits, "6–10 Lakhs" dropdowns).
- **Handles real-world forms:**
  - several work-history and education blocks; it presses "Add another" for extra jobs
  - Day/Month/Year date boxes and read-only date pickers
  - custom dropdowns, iframes and shadow DOM
  - React, Angular and Vue forms
  - multi-step forms: new steps fill automatically
- **AI only for leftovers.** Open questions ("Why do you want to join us?") go to the provider you choose, together with the job description from the page, in one request per form. Supported: Groq, OpenAI, Anthropic (Claude), OpenRouter, Gemini, or a model on your own laptop (Ollama, LM Studio, any OpenAI-compatible server).
- **Learns your answers.** Answer a question once and press **Save answers**. Similar questions on other sites get that answer from then on.
- **Tracks your applications.** Every form you fill is logged with company, role and date. Set the status (Applied, Interview, Offer…) and export to CSV.
- **You stay in control:**
  - it never overwrites what's already filled
  - it never touches password, OTP, Aadhaar, PAN or bank fields
  - it never clicks Submit
  - it highlights every change and offers undo
- **Light, dark or system theme**, across the popup, settings and the on-page panel.
- **Private.** Everything is stored only in your browser. Category, PwD status, date of birth, parents' names, address, phone and email are never sent with form questions.

## Install (load unpacked)

Step-by-step version with pictures: [SETUP.md](SETUP.md).

```bash
npm run build
```

This creates `dist/chrome` and `dist/firefox`. It needs Node 18+ and has no runtime dependencies.

**Chrome / Edge / Brave:** open `chrome://extensions`, turn on *Developer mode*, click *Load unpacked* and choose `dist/chrome`.

**Firefox 140+:** open `about:debugging#/runtime/this-firefox`, click *Load Temporary Add-on…* and pick `dist/firefox/manifest.json`. Temporary add-ons are removed when Firefox restarts. For a permanent install, sign the zip from `npm run package` at addons.mozilla.org; it can be unlisted and private. Firefox asks for your OK before any profile data goes to an online AI provider.

The settings page opens after install with a four-step checklist. Data from ResumeFlow v2, including a Groq key, is migrated automatically.

### Install with git (easiest to keep up to date)

Needs git and Node 18+. There is nothing to `npm install` for this.

```bash
git clone https://github.com/Vikraman111/ResumeFlow.git ~/ResumeFlow
cd ~/ResumeFlow && node scripts/build.mjs
```

Then load `~/ResumeFlow/dist/chrome` as above (*Load unpacked*).

### Update

**Installed with git:**

```bash
cd ~/ResumeFlow && git pull && node scripts/build.mjs
```

Then open `chrome://extensions` and press reload (↻) on ResumeFlow.

- Build after every pull. `dist/` is not in the repository, so pulling alone changes nothing.
- `main` always holds the latest release.

**Installed from a release zip:** download the new `resumeflow-chrome-x.y.z.zip` from [Releases](https://github.com/Vikraman111/ResumeFlow/releases), unzip it over the old files in the same folder, and press reload (↻) on ResumeFlow in `chrome://extensions`.

**Keep the same folder.** Chrome names an unpacked extension by its folder. Loaded from a new folder, it starts with an empty profile. To move it, press *Export backup* in Settings first, then *Import backup* after loading it from the new folder.

**Firefox:** a temporary add-on is removed on restart, so the git route does not suit Firefox. Use the signed version (see above).

## Use

1. **Settings:** add your resume, check the profile (fields marked *asked often* matter most), and optionally choose an AI helper.
2. **Open a job application** and click the ResumeFlow button → **Autofill this page**, or press **Alt+Shift+F**.
3. **Review the panel** (bottom right):
   - **Needs you** lists questions it couldn't answer. Click one to jump to it.
   - **Filled** shows each value and where it came from. ↺ undoes one field; **Undo all** undoes everything.
4. Press **Next** on the site and the new step fills by itself. **Fill again** is there if you need it.
5. **Save answers** remembers what you typed. **Report form** saves the form's field labels (never your answers) when something wasn't filled well. Find and export reports in Settings → Form reports.

Highlight colours: green = your profile, teal = saved answer, violet = AI, amber = needs you.

## AI helpers

All optional. Pick one in **Settings → AI helper**, then press **Test connection** and **Save**. **Load models** lists what your key or local server offers, so a retired default model never blocks you.

| Provider | Key | Notes |
|---|---|---|
| Groq | [console.groq.com/keys](https://console.groq.com/keys) | Free tier, fast |
| OpenAI | [platform.openai.com](https://platform.openai.com/api-keys) | |
| Anthropic (Claude) | [console.anthropic.com](https://console.anthropic.com/settings/keys) | Default `claude-opus-5-5`; `claude-haiku-5-5` is much cheaper |
| OpenRouter | [openrouter.ai/keys](https://openrouter.ai/keys) | Many models, one key |
| Google Gemini | [aistudio.google.com](https://aistudio.google.com/apikey) | |
| Ollama / LM Studio | none | On your laptop; see [docs/LOCAL_MODELS.md](docs/LOCAL_MODELS.md) |
| Custom | optional | Any OpenAI-compatible `/v1` server |

## How filling works

The full visual tour, with sequence, pipeline, data and code-map diagrams, is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
scan page, iframes and shadow DOM
  → rules: label / name / framework attributes / autocomplete / section heading → profile value, formatted for the field
           repeated blocks numbered in page order (job 1, job 2…; highest degree first)
  → saved answers for similar question text
  → AI, one batched request with the job description, only for real questions still open
  → anything left goes to "Needs you"
  → more jobs/degrees than blocks? press "Add another" and repeat
  → watch the page: new steps of the same form are filled as they appear
```

## Develop

```
src/
  common/   api.js · profile.js (schema, storage, migration, theme) · providers.js (AI) · resume-parse.js (offline reader)
            theme.js · theme-boot.js · ui.css (design tokens)
  content/  matcher.js (pure matching logic) · dom.js (scan + fill) · panel.js (on-page UI) · main.js (pipeline)
  background/background.js   injection, AI calls, resume parsing, application log, form reports, shortcut
  popup/ · options/ · vendor/ (PDF.js, Apache-2.0) · fonts/ (Anek Latin by Ek Type, OFL)
scripts/build.mjs           dist/chrome (MV3 service worker) and dist/firefox (MV3 event page)
tests/unit/                 node --test, no browser
tests/e2e/run.mjs           real extension in Playwright Chromium against tests/fixtures/*.html
tests/e2e/firefox.mjs       real extension in Firefox through WebDriver BiDi
```

```bash
npm test                         # unit tests
npm run test:e2e                 # Chromium (one-time: npm i && npx playwright install chromium)
npx @puppeteer/browsers install firefox@stable
FIREFOX_BIN=/path/to/firefox npm run test:firefox
npm run package                  # dist/resumeflow-{chrome,firefox}-<version>.zip
```

To teach ResumeFlow a new kind of field, add a rule to `RULES` in `src/content/matcher.js` (and to `resolve()` if it needs formatting), then add a case to `tests/unit/classify.test.mjs`. Field reports exported from Settings → Form reports are the easiest way to find what's missing. New profile fields only need adding to `SECTIONS` in `src/common/profile.js`, because the settings form is generated from it.

## Limits

- CAPTCHAs, logins, OTPs and declarations are always left to you, and ResumeFlow never submits.
- Very unusual widgets (canvas-drawn forms, image pickers) end up under *Needs you*. Saved answers cover them the next time.
- Only PDFs can be read for profile import. Scanned (image-only) PDFs have no text to read.

## License

MIT. Bundled: PDF.js (Apache-2.0), Anek Latin font (SIL OFL 1.1).
