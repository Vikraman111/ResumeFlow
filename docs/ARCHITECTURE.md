# How ResumeFlow works

A visual tour of the extension: what runs where, what happens when you press **Autofill**, how a form field is understood, and where your data goes. Every diagram here is Mermaid, so GitHub draws it as a picture.

**Contents**
1. [The big picture](#1-the-big-picture)
2. [What happens when you press Autofill](#2-what-happens-when-you-press-autofill)
3. [The fill pipeline](#3-the-fill-pipeline)
4. [How one field is understood](#4-how-one-field-is-understood)
5. [Repeated blocks and "Add another"](#5-repeated-blocks-and-add-another)
6. [Multi-step forms](#6-multi-step-forms)
7. [Resume import](#7-resume-import)
8. [AI providers](#8-ai-providers)
9. [What is stored, what is sent](#9-what-is-stored-what-is-sent)
10. [One source, two browsers](#10-one-source-two-browsers)
11. [Code map](#11-code-map)

---

## 1. The big picture

Four parts work together: the **popup** you click, the **settings page** where your profile lives, the **background** script that coordinates everything, and the **content scripts** that are injected into the job page only when you ask.

```mermaid
flowchart LR
    you(["You"])

    subgraph ext["ResumeFlow extension"]
        direction TB
        popup["Popup<br/>Autofill button, status"]
        settings["Settings page<br/>profile, resume, AI, applications"]
        bg["Background<br/>injects scripts, calls AI,<br/>logs applications"]
        store[("Browser storage<br/>profile, answers, resume,<br/>applications, settings")]
    end

    subgraph page["Job application page, every frame"]
        direction TB
        cs["Content scripts<br/>scan, match, fill"]
        form["The form fields"]
        panel["Review panel<br/>filled, needs you, undo"]
    end

    subgraph cloud["Only if you set one up"]
        ai["AI provider<br/>Groq, OpenAI, Claude, OpenRouter,<br/>Gemini or a local model"]
    end

    you -- "click or Alt+Shift+F" --> popup
    you -- "edit profile" --> settings
    popup -- "fill this tab" --> bg
    settings <--> store
    bg <-- "inject, run /<br/>leftover questions" --> cs
    cs -- "read profile" --> store
    cs -- "type, select, click" --> form
    cs --> panel
    bg <-- "one request per form" --> ai
```

Nothing runs on websites until you press Autofill. The content scripts are injected on demand, so ResumeFlow adds no cost to normal browsing.

---

## 2. What happens when you press Autofill

```mermaid
sequenceDiagram
    autonumber
    actor U as You
    participant P as Popup
    participant B as Background
    participant C as Content script (each frame)
    participant S as Storage
    participant A as AI provider

    U->>P: Autofill this page
    P->>B: RF_FILL_TAB(tab)
    B->>C: inject scripts into all frames
    B->>C: run fill
    C->>S: load profile, saved answers, resume, settings
    C->>C: scan fields, match rules, fill
    C->>C: try saved answers on what's left
    opt open questions remain and AI is set up
        C->>B: RF_AI_ANSWER(questions, job description)
        B->>S: load profile summary
        B->>A: one chat request
        A-->>B: JSON answers
        B-->>C: answers
        C->>C: fill AI answers
    end
    C->>C: show review panel, watch for next step
    C->>B: RF_TRACK(company, role, url)
    B->>S: add to Applications
    C-->>B: stats per frame
    B-->>P: total filled, needs you, AI used
    P-->>U: summary
```

---

## 3. The fill pipeline

Every field goes through the same funnel. Cheap, certain steps come first; AI is the last resort, and anything still unknown goes to you.

```mermaid
flowchart TD
    start(["Autofill pressed"]) --> scan["Scan the page<br/>inputs, selects, textareas, radio groups,<br/>checkbox groups, custom dropdowns,<br/>shadow DOM, iframes, file inputs"]
    scan --> each{{"For each field"}}
    each --> sens{"Password, OTP, Aadhaar,<br/>PAN, bank, CAPTCHA?"}
    sens -- yes --> skip["Never touched"]
    sens -- no --> has{"Already has a value?"}
    has -- "yes, overwrite off" --> keep["Kept as it is"]
    has -- no --> rule["Match a profile rule<br/>see section 4"]
    rule --> rok{"Value found and<br/>it fits the field?"}
    rok -- yes --> green["Filled from profile"]
    rok -- no --> saved{"Similar question in<br/>saved answers?"}
    saved -- yes --> teal["Filled from saved answer"]
    saved -- no --> q{"A real question and<br/>AI is set up?"}
    q -- yes --> ai["Batched into one AI request<br/>with the job description"]
    ai --> aok{"Usable answer?"}
    aok -- yes --> violet["Filled by AI"]
    aok -- no --> amber["Needs you"]
    q -- no --> amber

    green & teal & violet & amber --> more{"More jobs or degrees in the<br/>profile than blocks on the form?"}
    more -- "yes, Add another button found" --> add["Click Add another, wait, rescan"] --> scan
    more -- no --> done["Show review panel<br/>log application<br/>watch for the next step"]

    classDef g fill:#e4f3ec,stroke:#16794c,color:#0b3d27
    classDef t fill:#e0f3f5,stroke:#0b7783,color:#053c42
    classDef v fill:#efeafc,stroke:#6a47d4,color:#2e1a6e
    classDef a fill:#fdf2e0,stroke:#b86e00,color:#4d2e00
    classDef n fill:#f3f5f8,stroke:#5d6879,color:#18202d
    class green g
    class teal t
    class violet v
    class amber a
    class skip,keep n
```

The colours match what you see on the page: **green** = your profile, **teal** = a saved answer, **violet** = AI, **amber** = needs you.

---

## 4. How one field is understood

A field's meaning comes from several signals. ResumeFlow scores each rule against all of them and keeps the best match.

```mermaid
flowchart LR
    subgraph signals["Signals read from the page"]
        l["Label text<br/>label for=, aria-labelledby,<br/>nearby text"]
        a["Attributes<br/>name, id, data-automation-id,<br/>formcontrolname, data-testid"]
        ac["autocomplete<br/>given-name, postal-code…"]
        ph["Placeholder<br/>DD/MM/YYYY, 10-digit…"]
        sec["Section heading<br/>or fieldset legend"]
    end

    subgraph context["Context checks"]
        lvl["Education level?<br/>Class 10, Class 12,<br/>Diploma, UG, PG"]
        adr["Address kind?<br/>current or permanent"]
        blk["Inside a work or<br/>education block?"]
        dt["Part of a split date?<br/>Day / Month / Year"]
    end

    score["Rule scoring<br/>autocomplete 100<br/>label 70<br/>attribute 45<br/>placeholder 35"]
    key["Profile key<br/>e.g. edu.hsc.score"]
    fmt["Formatter<br/>shapes the value<br/>for this field"]
    out(["Value typed, selected<br/>or clicked"])

    l & a & ac & ph --> score
    sec --> lvl & adr & blk
    l --> dt
    lvl & adr & blk & dt --> score
    score --> key --> fmt --> out
```

The formatter turns one profile value into what each form expects:

| Profile value | Field | Filled as |
|---|---|---|
| DOB `1999-04-07` | date picker | `1999-04-07` |
| | text, placeholder DD/MM/YYYY | `07/04/1999` |
| | Day / Month / Year selects | `7` / `April` / `1999` |
| Expected CTC `9` (LPA) | "Expected CTC (LPA)" | `9` |
| | "Expected CTC (₹ per annum)" | `900000` |
| | "Expected salary per month" | `75000` |
| | dropdown "6–10 Lakhs" | picks the matching range |
| Notice `30` days | dropdown | `1 Month` or `30 days` |
| | "Notice period (in days)" | `30` |
| Phone `9876543210` | max 10 characters | `9876543210` |
| | "Phone (with country code)" | `+919876543210` |
| Experience 2 y 6 m | "Years" + "Months" fields | `2` and `6` |
| | single "Total experience" | `2.5` |
| | dropdown "1–3 years" | picks the matching range |
| State `Tamil Nadu` | dropdown with codes | `TN` |

The same rules also understand "Percentage" under a *Class X* heading as your 10th marks, and "City" under *Permanent address* as your permanent city.

---

## 5. Repeated blocks and "Add another"

Forms like Workday show one empty *Work Experience* block and an **Add another** button. ResumeFlow numbers blocks in page order and keeps adding until your history fits.

```mermaid
flowchart TD
    subgraph profile["Your profile"]
        j1["Job 1: Systems Engineer, Infosys<br/>current"]
        j2["Job 2: Software Intern, Zoho"]
        e1["Highest degree: B.E, PSG"]
        e2["Class 12"]
    end

    subgraph form["The form"]
        b1["Work block 1"]
        add["Add another"]
        b2["Work block 2<br/>appears after the click"]
        eb1["Education block 1"]
    end

    j1 -- "current job first" --> b1
    b1 -. "profile has more jobs than blocks" .-> add
    add -- click, wait, rescan --> b2
    j2 --> b2
    e1 -- "highest degree first" --> eb1
```

Blocks are numbered by watching for repeated fields: a second *Company* field starts block 2. Split dates (*From: Month / Year*) are treated as one field, so they don't start a new block.

---

## 6. Multi-step forms

After you press Autofill once, ResumeFlow watches that page. When the site shows the next step, new fields are filled without another click.

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Filling: you press Autofill
    Filling --> Watching: panel shown
    Watching --> Checking: page changed (debounced 0.9 s)
    Checking --> Watching: no new fields
    Checking --> Filling: new fields found
    Watching --> Stopped: panel closed, Undo all, or 30 minutes
    Stopped --> [*]
```

It never starts on its own on a page where you didn't press Autofill, and you can turn it off in Settings → How filling works.

---

## 7. Resume import

Your PDF is read inside the settings page by PDF.js. Then you choose how to understand it.

```mermaid
flowchart LR
    pdf["Resume PDF"] --> store["Saved as your resume<br/>for upload fields"]
    pdf --> text["Text extracted on your computer<br/>PDF.js"]
    text --> choice{"How to read it?"}
    choice -- "Quick import" --> quick["Offline parser<br/>email, phone, links, name,<br/>skills, marks, years"]
    choice -- "Fill profile with AI" --> ai["Your AI helper<br/>returns structured profile JSON"]
    quick & ai --> review["Review dialog<br/>tick what to add<br/>filled fields unticked by default"]
    review -- "Add to profile" --> prof[("Profile")]
```

Nothing is added without your review. Jobs already in your work history are recognised and not added twice.

---

## 8. AI providers

All providers sit behind one small interface. Seven speak the OpenAI chat format; Claude uses Anthropic's Messages API.

```mermaid
flowchart TD
    req["chat(system, user)"] --> kind{"Provider kind"}
    kind -- "OpenAI-compatible" --> oa["POST /chat/completions"]
    kind -- "Anthropic" --> an["POST /v1/messages"]
    oa --> groq["Groq"] & openai["OpenAI"] & orr["OpenRouter"] & gem["Gemini"]
    oa --> local["On your laptop<br/>Ollama, LM Studio,<br/>any /v1 server"]
    an --> claude["Claude"]
    groq & openai & orr & gem & local & claude --> parse["Extract JSON<br/>tolerates code fences and think blocks"]
    parse --> ans(["answers by field id"])
```

**Load models** asks the provider which models exist, so a retired default never leaves you stuck. Errors are turned into plain fixes, for example "Ollama refused the request: set OLLAMA_ORIGINS".

---

## 9. What is stored, what is sent

Everything lives in the browser's extension storage on your computer. Only a narrow slice ever leaves, and only to the AI provider you picked.

```mermaid
flowchart LR
    subgraph local["Stays in your browser"]
        p["profile"]
        s["settings3<br/>AI keys, theme, options"]
        an["answers<br/>saved answers"]
        r["resumeFile"]
        ap["applications"]
        rep["reports<br/>field labels only"]
    end

    subgraph never["Never sent with form questions"]
        n1["Category, PwD"]
        n2["Date of birth"]
        n3["Parents' names"]
        n4["Address, phone, email"]
    end

    subgraph sent["Sent to your AI helper"]
        q["Open questions and their options"]
        jd["Job description from the page"]
        sum["Profile summary: name, city, education,<br/>skills, experience, CTC, notice, preferences"]
    end

    p --> sum
    p -.-x never
    sent --> prov(["AI provider you chose"])
```

Some fields are never read at all: passwords, OTPs, CAPTCHAs, Aadhaar, PAN and bank details. Resume import with AI is the one exception to the "never sent" list, because it sends your resume text so it can be read. The settings page says so before you use it. Firefox also asks for your consent before anything goes to an online provider.

---

## 10. One source, two browsers

```mermaid
flowchart LR
    src["src/<br/>one codebase, no bundler"] --> build["scripts/build.mjs"]
    build --> chrome["dist/chrome<br/>MV3 service worker<br/>minimum Chrome 110"]
    build --> firefox["dist/firefox<br/>MV3 event page<br/>Firefox 140+, gecko id,<br/>data-collection consent"]
    chrome --> zc["resumeflow-chrome.zip"]
    firefox --> zf["resumeflow-firefox.zip"]
```

The background script detects which environment it is in. In Chrome it loads the shared files with `importScripts`; in Firefox the manifest lists them. A tiny shim (`common/api.js`) picks Firefox's `browser` or Chrome's `chrome` API, so the rest of the code doesn't care.

---

## 11. Code map

```mermaid
flowchart TD
    subgraph common["src/common: shared"]
        api["api.js<br/>browser shim"]
        profile["profile.js<br/>schema, defaults, storage,<br/>v2 migration, theme"]
        prov["providers.js<br/>AI providers"]
        rp["resume-parse.js<br/>offline resume reader"]
        theme["theme.js + theme-boot.js<br/>light / dark / system"]
        css["ui.css<br/>design tokens, Anek Latin"]
    end
    subgraph content["src/content: runs on the job page"]
        matcher["matcher.js<br/>rules, context, formatting,<br/>option and range matching"]
        dom["dom.js<br/>scan, labels, fill,<br/>dropdowns, undo, highlight"]
        panelc["panel.js<br/>review panel and toasts"]
        main["main.js<br/>pipeline, add another,<br/>next-step watcher, tracking"]
    end
    bgc["src/background/background.js<br/>injection, AI, resume parsing,<br/>applications, reports, shortcut"]
    ui["src/popup and src/options<br/>the screens you use"]

    main --> matcher & dom & panelc
    matcher --> profile
    bgc --> prov & profile
    ui --> profile & prov & theme & rp
```

| Task | Where to change it |
|---|---|
| A field is not recognised | `RULES` in `src/content/matcher.js`, plus a case in `tests/unit/classify.test.mjs` |
| A value is formatted wrong | `resolve()` / `matchOption()` in `src/content/matcher.js`, plus `tests/unit/resolve.test.mjs` |
| A widget is not filled | `src/content/dom.js`, plus a fixture in `tests/fixtures/` |
| New profile field | `SECTIONS` in `src/common/profile.js`; the settings form is generated from it |
| New AI provider | `PROVIDERS` in `src/common/providers.js` |

---

## Screens

| | Light | Dark |
|---|---|---|
| Popup | ![Popup, light](images/popup-light.png) | ![Popup, dark](images/popup-dark.png) |
| Settings | ![Settings, light](images/options-light.png) | ![Settings, dark](images/options-dark.png) |
| Review panel on a form | ![Panel, light](images/panel-light.png) | ![Panel, dark](images/panel-dark.png) |

| AI helper settings | Applications tracker |
|---|---|
| ![AI settings](images/options-ai-light.png) | ![Applications](images/options-apps-dark.png) |
