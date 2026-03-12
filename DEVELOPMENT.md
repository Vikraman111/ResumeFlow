# Development Guide - ResumeFlow

Complete setup and development guide for ResumeFlow contributors.

## Quick Start (5 minutes)

### 1. Clone Repository
```bash
git clone https://github.com/vikraman111/ResumeFlow-Extension.git
cd ResumeFlow-Extension
```

### 2. Load in Browser

**Chrome:**
```
1. Open chrome://extensions/
2. Enable "Developer mode" (top-right toggle)
3. Click "Load unpacked"
4. Select the "resumeflow" folder
5. Done!
```

**Firefox:**
```
1. Open about:debugging#/runtime/this-firefox
2. Click "Load Temporary Add-on"
3. Select resumeflow/manifest.json
4. Done!
```

### 3. Test It
1. Click ResumeFlow icon in toolbar
2. Click "Settings"
3. Get free Groq API key: https://console.groq.com
4. Paste in ResumeFlow Settings
5. Click "Test API Key"
6. Go to any job application form
7. Click ResumeFlow → "Fill Form"

## Architecture

### Extension Flow

```
BACKGROUND (background.js)
├─ Listens to messages from content script
├─ Handles AI mapping with Groq API
├─ Manages deterministic field matchers
├─ Stores resume data & settings
└─ Sends back field mappings

CONTENT (content.js)
├─ Runs on every page
├─ Scans for form fields
├─ Sends fields to background for mapping
├─ Receives mappings from background
└─ Fills form fields on UI + visual feedback

POPUP (popup.html/js)
├─ Shows ResumeFlow interface
├─ Resume data entry form
├─ "Fill Form" button
├─ Quick status display
└─ Links to Settings

OPTIONS (options.html/js)
└─ Settings page (API key, preferences)
```

### Communication Flow

```
1. User clicks "Fill Form" in popup
2. Popup sends message to background: type: 'FILL_FORM'
3. Background injects content.js into tab
4. Content.js scans fields → sends to background
5. Background applies deterministic matchers
6. Background calls Groq API for AI mapping
7. Background merges & validates results
8. Content.js receives mappings
9. Content.js fills form fields
10. User sees visual feedback
```

## Key Components

### 1. Field Scanning (content.js)

```javascript
// Scans DOM for fillable fields
function scanFields() {
  // Selects: input, textarea, select
  // Skips: hidden, submit, file, captcha
  // Extracts: label, name, id, placeholder, options
  // Returns array of field descriptors
}
```

**What it extracts for each field:**
```
{
  fieldId: "unique_id",
  position: 5,
  type: "text|email|number|select|textarea",
  label: "What we see to user",
  placeholder: "hint text",
  name: "form-name-attribute",
  id: "form-id-attribute",
  options: [{value: "...", text: "..."}],
  nearbyText: "context around field",
  sectionHeading: "Address Information"
}
```

### 2. Deterministic Matching (background.js)

```javascript
// Runs BEFORE AI — no API calls needed
buildAddressPreMap(fields, resumeData) {
  // 11 matchers for common fields:
  // - matchStreet()
  // - matchCity()
  // - matchState()
  // - matchZip()
  // - matchCountry()
  // - matchFirstName()
  // - matchLastName()
  // - matchEmail()
  // - matchPhone()
  // - matchAltPhone()
  // - matchSkills()
}
```

**Priority order (stops at first match):**
1. First Name
2. Last Name
3. Email
4. Phone
5. Alt Phone
6. Street
7. City
8. State
9. Zip
10. Country
11. Skills

### 3. AI Mapping (background.js via Groq)

```javascript
// Gets remaining unmapped fields
// Sends to Groq with instructions
// Groq LLM returns confident mappings
// Merges AI + deterministic results

mapFieldsWithAI(fields) {
  // 1. Get resume data
  // 2. Apply deterministic matching
  // 3. Call Groq API with remaining fields
  // 4. Merge results (deterministic override AI)
  // 5. Post-process (filter unmapped text)
  // 6. Return final mappings
}
```

**Groq Models (in priority order):**
- `llama-3.1-8b-instant` (fastest, free tier)
- `llama3-8b-8192` (fallback)
- `llama3-70b-8192` (slower, more accurate)

### 4. Form Filling (content.js)

```javascript
// Takes mappings from background
// Finds field elements by ID
// Fills with values using:
// - input.value = value
// - textarea.value = value
// - select.value = value
// - checkbox.checked = true/false

// Highlights field:
// - Green: filled with confidence
// - Yellow: needs confirmation
// - White: skipped (unmapped)
```

## Data Structures

### Resume Data (Stored in Chrome Storage)
```javascript
{
  personal: {
    firstName: "Vikraman",
    lastName: "SP",
    email: "user@example.com",
    phone: "9876543210",
    address: "123 Main St",
    city: "Chennai",
    state: "Tamil Nadu",
    pinCode: "600089",
    country: "India",
    // ... more fields
  },
  experience: [{
    company: "TechCorp",
    title: "Senior Developer",
    location: "Chennai",
    startDate: "2021-01",
    endDate: "2024-03",
    description: "..."
  }],
  education: [{
    school: "IIT Madras",
    degree: "B.Tech",
    field: "Computer Science",
    percentage: "8.5",
    endDate: "2021"
  }],
  skills: ["Java", "React", "AWS", ...],
  // ... more arrays
}
```

### Groq AI Response
```javascript
{
  mappings: [
    {
      fieldId: "rf_123",
      value: "Vikraman",
      confidence: "high",
      needsConfirmation: false,
      reason: "direct match with firstName"
    }
  ],
  unmapped: ["rf_999", "rf_888"] // Couldn't map these
}
```

## Important Code Locations

### Field Matching logic
📍 **File:** `background/background.js` (lines 375-530)
- `buildAddressPreMap()` — deterministic matchers
- 11 individual matcher functions
- Word boundary aware pattern matching

### AI Integration
📍 **File:** `background/background.js` (lines 128-195)
- `mapFieldsWithAI()` — main orchestration
- `callGroq()` — API communication
- Groq model fallback logic

### Form Scanning
📍 **File:** `content/content.js` (lines 90-145)
- `scanFields()` — DOM traversal
- `buildDescriptor()` — field analysis
- `findLabel()` — intelligent label detection

### Form Filling
📍 **File:** `content/content.js` (lines 50-90)
- `fillField()` — applies values to DOM
- `highlightField()` — visual feedback

## Testing

### Manual Testing
1. Write test form in HTML (optional)
2. Load extension in browser
3. Fill resume data
4. Test on form
5. Check DevTools console (F12) for errors

### Test Checklist
```
✅ Chrome loads without errors
✅ Firefox loads without errors
✅ Popup opens
✅ Resume data saves
✅ API key testing works
✅ Form scanning detects fields
✅ Form filling completes
✅ No console errors
✅ Address fields fill correctly
✅ Skills field fills correctly
```

### Debug Mode
Open DevTools (F12) and check:

**Background errors:**
```
Chrome: Background page link in extensions page
Firefox: Debug add-on (about:debugging)
```

**Content script errors:**
```
Console tab → Filter by extension name
```

### Common Issues

**"Cannot find element with ID"**
- Field ID might change on page
- Try matching by name instead
- Check if field is in iframe (more complex)

**"unmapped showing in field"**
- Check post-processing in mapFieldsWithAI()
- Value should be filtered to empty string
- Verify matchZip/matchCity etc returning valid data

**API key errors**
- Get new key from console.groq.com
- Check no extra spaces/newlines
- Try testing first before filling form

**Form not filling**
- Page might reload/change after scan
- Some forms use JavaScript frameworks (React, Angular)
- Try refreshing page, then fill again
- Check if form has same-origin policy

## Performance Tips

### Optimization
- Deterministic matching is instant (no API)
- AI call takes 1-3 seconds
- Filling happens instantly after mappings received
- Use `await delay()` for complex forms that render slowly

### API Efficiency
- Free tier: 20K tokens/minute
- Average form: 100-500 tokens
- Can fill 40-200 forms/minute free
- Per-field cost: ~5-25 tokens

## Best Practices

### Code Style
- ✅ Descriptive variable names
- ✅ Comments for WHY (not WHAT)
- ✅ Modular functions (single responsibility)
- ✅ No nested callbacks (use async/await)
- ✅ Error handling everywhere

### Field Matching
- ✅ Check both label AND name attribute
- ✅ Use word boundaries in regex
- ✅ Exclude false positives explicitly
- ✅ Handle misspellings gracefully

### API Calls
- ✅ Always test API key first
- ✅ Have fallback models
- ✅ Handle network timeouts
- ✅ Cache results if possible

### Form Filling
- ✅ Check if element exists before filling
- ✅ Handle both text inputs and selects
- ✅ Trigger change events so frameworks detect changes
- ✅ Validate data before filling

## Browser APIs Used

```javascript
// Storage
chrome.storage.local.get/set()

// Messaging
chrome.runtime.sendMessage()
chrome.runtime.onMessage.addListener()

// Tabs
chrome.tabs.query()
chrome.tabs.executeScript()
chrome.tabs.insertCSS()
chrome.tabs.sendMessage()

// Commands
chrome.commands.onCommand.addListener()

// Runtime
chrome.runtime.lastError
```

## Debugging Commands

### Check background logs
```javascript
// In background.js
console.log('[ResumeFlow]', 'Message here');

// View in: Chrome DevTools → Background page
```

### Check content script logs
```javascript
// In content.js
console.log('[ResumeFlow Content]', 'Message here');

// View in: Page Console (F12)
```

### Test API from console
```javascript
// In background console
chrome.storage.local.get('resumeData', (r) => console.log(r));
chrome.storage.local.get('settings', (r) => console.log(r));
```

## Next Steps

1. **Understand the codebase**
   - Read through background.js (main logic)
   - Read through content.js (form interaction)
   - Run it in your browser

2. **Read Issues**
   - Find something to work on
   - Leave a comment saying you're interested
   - Ask questions if unclear

3. **Make a change**
   - Small bug fix or feature
   - Test thoroughly
   - Submit PR

4. **Join discussions**
   - Help answer questions
   - Report issues you find
   - Suggest improvements

## Resources

- 📖 [README.md](README.md) — User-facing docs
- 📋 [CONTRIBUTING.md](CONTRIBUTING.md) — Contribution guide
- 🔗 [Chrome Extension Docs](https://developer.chrome.com/docs/extensions/)
- 🔗 [Firefox Add-on Docs](https://developer.mozilla.org/docs/Mozilla/Add-ons/WebExtensions/)
- 🔗 [Groq Docs](https://console.groq.com/docs)
- 💬 [Issues](https://github.com/vikraman111/ResumeFlow-Extension/issues)

## Questions?

📧 Email: s.p.vikraman0404@gmail.com
🐛 GitHub Issues: Ask in relevant issue  
💬 Start discussion on GitHub

---

**Happy developing!** 🚀

Made with ❤️ by Vikraman SP
