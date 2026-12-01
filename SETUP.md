# Setting up ResumeFlow

From zero to your first auto-filled application in about ten minutes. For how it works inside, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```mermaid
flowchart LR
    a["1. Get the code<br/>and build"] --> b["2. Load into<br/>Chrome or Firefox"]
    b --> c["3. Add your resume<br/>and check the profile"]
    c --> d["4. Optional:<br/>choose an AI helper"]
    d --> e["5. Open a job form<br/>and press Alt+Shift+F"]
```

## What you need

- **Chrome, Edge or Brave** (version 110+), or **Firefox** (version 140+)
- **Node.js 18 or newer**, only to build. Check with `node -v`; install from [nodejs.org](https://nodejs.org) if needed.
- **Your resume as a PDF** (recommended)

## 1. Get the code and build

```bash
git clone https://github.com/Vikraman111/ResumeFlow.git
```

```bash
cd ResumeFlow
```

```bash
npm run build
```

This creates two ready-to-load folders, and needs no `npm install`:

```
dist/
  chrome/    load this in Chrome, Edge, Brave
  firefox/   load this in Firefox
```

## 2. Load it into your browser

### Chrome, Edge or Brave

```mermaid
flowchart LR
    a["Open chrome://extensions"] --> b["Turn on<br/>Developer mode<br/>(top right)"] --> c["Click<br/>Load unpacked"] --> d["Choose the<br/>dist/chrome folder"] --> e["Pin ResumeFlow<br/>from the puzzle icon"]
```

1. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `dist/chrome` folder.
4. Click the puzzle icon in the toolbar and pin **ResumeFlow** so its button is always visible.

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `dist/firefox/manifest.json`.

Firefox removes temporary add-ons when it restarts. To keep it installed permanently:

```bash
npm run package
```

Then upload `dist/resumeflow-firefox-<version>.zip` at [addons.mozilla.org/developers](https://addons.mozilla.org/developers/), choosing **On your own** (unlisted). It stays private to you, and Mozilla signs it so it survives restarts.

The settings page opens automatically after installing.

## 3. Add your resume and check your profile

The settings page starts with a four-step checklist:

![Settings page with the getting-started checklist](docs/images/options-light.png)

1. **Add your resume.** Drop your PDF in the *Resume* section. It is attached to "upload resume" fields from now on.
2. **Fill your profile from it.**
   - **Quick import, no AI** reads it on your computer.
   - **Fill profile with AI** reads more, but needs step 4 first.

   Either way you get a review list: tick what to add, then press **Add to profile**.
3. **Check the rest.** Fields marked *asked often* are the ones most companies want: CTC, notice period, Class 10/12 and graduation marks, and so on. The bar at the top shows how complete you are. Everything saves as you type.
4. **Add your jobs** under *Work history*, newest first. Mark your current one, if any.

## 4. Optional: choose an AI helper

Most fields need no AI. AI only answers open questions like *"Why do you want to join us?"*, and is needed for *Fill profile with AI*.

```mermaid
flowchart TD
    q{"What do you want?"}
    q -- "Free and fast,<br/>online" --> groq["Groq<br/>free key at console.groq.com"]
    q -- "Best written answers" --> paid["OpenAI or Claude<br/>paid key"]
    q -- "Many models,<br/>one key" --> or["OpenRouter"]
    q -- "Nothing leaves<br/>my laptop" --> local["Ollama or LM Studio<br/>see docs/LOCAL_MODELS.md"]
    q -- "No AI at all" --> off["Leave it Off<br/>profile and saved answers only"]
```

1. Settings → **AI helper** → choose a provider.
2. Paste the API key. For a local model, check the server URL instead.
3. Press **Load models** and pick one, or keep the default.
4. Press **Test connection**. You should see *Working* and the time it took.
5. Press **Save**. AI settings only take effect after you save; everything else in Settings saves as you type.

| Provider | Where to get a key |
|---|---|
| Groq | [console.groq.com/keys](https://console.groq.com/keys) (free tier) |
| OpenAI | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |
| Anthropic (Claude) | [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys) |
| OpenRouter | [openrouter.ai/keys](https://openrouter.ai/keys) |
| Google Gemini | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| Ollama / LM Studio | no key: [docs/LOCAL_MODELS.md](docs/LOCAL_MODELS.md) |

Keys are stored only in your browser. In Firefox, press **Allow** when asked; Firefox wants your OK before profile details go to an online provider.

![AI helper settings](docs/images/options-ai-light.png)

## 5. Fill your first application

1. Open a job application form. On many sites you need to press the site's **Apply** button first.
2. Click the ResumeFlow button → **Autofill this page**, or press **Alt+Shift+F** (Option+Shift+F on a Mac).

   ![Popup](docs/images/popup-light.png)

3. Check the panel in the bottom-right corner:
   - **Needs you** lists questions it couldn't answer. Click one to jump to it.
   - **Filled** shows every value and where it came from. ↺ undoes one field.

   ![Review panel](docs/images/panel-light.png)

4. Answer what's left and press **Save answers**. Similar questions on other sites will use those answers.
5. Press **Next** on the site; the new step fills by itself.
6. Review, then submit on the site yourself. ResumeFlow never submits.

Every filled form appears under Settings → **Applications**, where you can set its status and export everything to CSV.

## Light or dark

Use the **System / Light / Dark** switch at the top of the settings page or in the popup. The on-page panel follows it too.

## Change the keyboard shortcut

- **Chrome / Edge / Brave:** `chrome://extensions/shortcuts`
- **Firefox:** `about:addons` → gear icon → **Manage Extension Shortcuts**

## Updating

```bash
git pull
```

```bash
npm run build
```

Then press the reload icon on ResumeFlow in `chrome://extensions` (or **Reload** in Firefox's `about:debugging`). Your profile, answers and applications are kept.

## Moving to another browser or computer

Settings → **Backup and reset** → **Export backup**. In the other browser, use **Import backup**. API keys are left out unless you tick *Include API keys*.

## Troubleshooting

| What you see | What to do |
|---|---|
| "No form fields on this page yet" | Open the actual application form; press the site's Apply button first. |
| "Browsers don't let extensions run on this page" | Store pages, `chrome://` and similar pages are off limits. Use a normal website. |
| A field you expected wasn't filled | It may already have had a value (ResumeFlow never overwrites unless you turn that on), or the label was unusual. Press **Report form** in the panel and share the report from Settings → Form reports. |
| Dropdown not picked | Fill it by hand once. If the question repeats on other sites, press **Save answers**. |
| AI: "Invalid or unauthorised API key" | Paste the key again in Settings → AI helper, press Test connection, then Save. |
| AI: "Model not found" | Press **Load models** and choose one from the list. |
| AI: "Cannot reach Ollama" or "refused the request" | See [docs/LOCAL_MODELS.md](docs/LOCAL_MODELS.md); usually Ollama isn't running, or OLLAMA_ORIGINS isn't set. |
| Resume import says no readable text | The PDF is a scanned image. Export your resume to PDF from Word or Google Docs instead. |
| Firefox: "needs your OK before profile details are sent" | Settings → AI helper → **Allow**. |
| Extension stopped working after editing code | Run `npm run build` again and reload the extension. |

## For developers

```bash
npm install                      # dev tools only: Playwright, PDF.js source, Puppeteer
```

```bash
npx playwright install chromium  # once, for end-to-end tests
```

```bash
npm test                         # unit tests, no browser
```

```bash
npm run test:e2e                 # real extension in Chromium against tests/fixtures
```

Firefox end-to-end, using a downloaded Firefox:

```bash
npx @puppeteer/browsers install firefox@stable
```

```bash
FIREFOX_BIN=/path/printed/above/firefox npm run test:firefox
```

The end-to-end run also saves light and dark screenshots of every screen to `test-results/`. See [CONTRIBUTING.md](CONTRIBUTING.md) for where to change things.
