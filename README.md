# ResumeFlow - AI-Powered Job Application Form Filler

![ResumeFlow Logo](icons/icon-128.png)

**ResumeFlow** is a browser extension that automatically fills job application forms using your resume data and AI intelligence. Save hours on repetitive form filling and apply to more jobs in less time.

## Features

✨ **Intelligent Form Filling**
- Automatically detects and fills form fields from your resume
- Uses Groq AI to intelligently map fields to your data
- Supports text inputs, textareas, selects, checkboxes, and more
- Works on Salesforce, LinkedIn, ApplicantTracking Systems, and more

🎯 **Comprehensive Field Support**
- Personal Information (Name, Email, Phone, Address)
- Location Fields (City, State, Zip, Country)
- Skills & Expertise
- Education & Work Experience
- Languages & Certifications
- Salary & CTC (Cost to Company)
- Custom fields with AI inference

🔒 **Privacy & Security**
- Your data stays local — only sent to Groq for intelligent mapping
- Aadhar numbers and sensitive fields excluded
- No tracking or analytics
- Open source for transparency

⚡ **Fast & Reliable**
- Works eod (end-of-day) consistently
- Fallback support for multiple AI models
- Clear visual feedback on filled/unfilled fields
- Manual confirmation option for uncertain matches

## Installation

### For Chrome/Chromium
1. **Download the extension:**
   - Go to [Releases](https://github.com/vikraman111/ResumeFlow-Extension/releases)
   - Download `ResumeFlow.zip`
   - Extract to any folder

2. **Load in Chrome:**
   - Open Chrome and go to `chrome://extensions/`
   - Enable **Developer Mode** (top right toggle)
   - Click **Load unpacked**
   - Select the extracted `resumeflow` folder
   - Confirm the extension appears in your extensions list

3. **Configure:**
   - Click the ResumeFlow icon in your toolbar
   - Click **Settings**
   - Go to [console.groq.com](https://console.groq.com) (free account)
   - Copy your API key
   - Paste into ResumeFlow Settings
   - Click **Test API Key** to verify

### For Firefox
1. **Download the extension:**
   - Go to [Releases](https://github.com/vikraman111/ResumeFlow-Extension/releases)
   - Download `ResumeFlow.zip`
   - Extract to any folder

2. **Load in Firefox:**
   - Open Firefox and go to `about:debugging#/runtime/this-firefox`
   - Click **Load Temporary Add-on**
   - Navigate to the extracted `resumeflow` folder
   - Select `manifest.json`
   - Confirm the extension appears

3. **Configure:**
   - Same as Chrome (see above)
   - **Note:** Temporary add-ons unload on Firefox restart. For permanent installation, wait for official Firefox Store listing.

### Development Setup
```bash
# Clone the repository
git clone https://github.com/vikraman111/ResumeFlow-Extension.git
cd ResumeFlow-Extension

# No build required — ready to use!
# Just load the `resumeflow` folder as an unpacked extension
```

## Usage Guide

### Step 1: Fill Your Resume
1. Click the ResumeFlow icon in your toolbar
2. Click **Resume Data**
3. Fill in your:
   - **Personal Information:** Name, email, phone, address, city, state, zip, country
   - **Education:** Schools, degrees, fields, GPA/percentage, graduation year
   - **Experience:** Companies, titles, locations, start/end dates, descriptions
   - **Skills:** Languages, technical skills, tools
   - **Languages & Certifications:** List your languages and any certifications
   - **Additional Info:** CTC, notice period, category, PWD status, work authorization
4. Click **Save Resume**

### Step 2: Use On Job Applications
1. **Navigate to a job application form** on any website (LinkedIn, Indeed, company websites, ATS platforms)
2. **Click the ResumeFlow icon** → **Fill Form**
3. **Wait for the magic:**
   - ResumeFlow scans all form fields
   - Sends data to Groq AI for intelligent mapping
   - Fills matched fields automatically
   - Highlights unfilled fields for manual entry

### Step 3: Review & Submit
- ✅ **Green fields** = Auto-filled with high confidence
- 🟡 **Yellow fields** = Need manual confirmation (click to review)
- ⚪ **White fields** = Couldn't be mapped (requires manual entry)
- **Submit** your application!

### Advanced Features

**"Clear Fills" Button**
- Clears all previously filled values from the current form
- Useful if you made a mistake and want to re-fill

**Settings Panel**
- **API Key:** Groq API key for AI intelligence
- **Test API Key:** Verify your key works
- **Auto-fill *(coming soon)*** : Auto-fill when form loads
- **Show Confirmation *(coming soon)*** : Always ask before filling uncertain matches

## How It Works

```
1. Form Scanning
   └─> Extension finds all fillable fields (input, textarea, select, etc.)
   
2. Field Detection
   └─> Extracts labels, names, IDs, placeholders for each field
   
3. Deterministic Matching (No AI needed for these)
   ├─> Matches address fields (Street, City, State, Zip, Country)
   ├─> Matches contact info (Email, Phone, Name)
   └─> Matches skills with exact pattern matching
   
4. AI Intelligence (Groq LLM)
   └─> For remaining fields, uses context to infer:
       • Education mapping (SSC, HSC, UG, PG percentages)
       • CTC/Salary fields
       • Custom fields with context
       • Generated responses (cover letters, "why join" fields)
       
5. Merge & Validate
   ├─> Deterministic matches override AI
   ├─> Removes placeholder text from user fields
   └─> Only fills with actual data (never guesses)
       
6. Form Filling
   └─> Applies to UI with visual feedback
```

## Field Mapping Reference

### Address Fields (Automatically Matched)
| Form Field | Maps To | Example |
|---|---|---|
| Street / Address | address | "123 Main St, Apt 4B" |
| City / Town | city | "Chennai" |
| State / Province | state | "Tamil Nadu" |
| Zip / Postal / PIN Code | pinCode | "600089" |
| Country | country | "India" |

### Contact Fields (Automatically Matched)
| Form Field | Maps To | Example |
|---|---|---|
| First Name | firstName | "Vikraman" |
| Last Name | lastName | "SP" |
| Email | email | "s.p.vikraman@example.com" |
| Phone / Mobile | phone | "9876543210" |
| Alt Phone | altPhone | "9123456789" |

### Skills & Expertise (Automatically Matched)
| Form Field | Maps To | Example |
|---|---|---|
| Skills | skills | "Java, React, Node.js, AWS" |
| Languages | languages | "English, Hindi, Tamil" |

### Complex Fields (AI Matched)
| Form Field | Maps To | Example |
|---|---|---|
| 10th Marks / SSC % | sscPercentage | "85" |
| 12th Marks / HSC % | hscPercentage | "92" |
| UG Percentage / CGPA | ugPercentage | "8.5" |
| PG Percentage / CGPA | pgPercentage | "9.0" |
| Current CTC | ctcCurrent | "18 LPA" |
| Expected CTC | ctcExpected | "25 LPA" |
| Notice Period | noticePeriod | "30 days" |
| Work Authorization | workAuthorization | "Indian Citizen" |
| Category | category | "General / OBC / SC / ST" |
| PWD Status | differentlyAbled | "Yes / No" |

### Generated Fields (AI Generated)
| Form Field | Generated From |
|---|---|
| Cover Letter | Summary + Skills |
| Why Join This Company | Summary + Company context |
| About You | Professional summary |

## Supported Form Types

✅ **Text Inputs** — All text fields, emails, numbers, dates
✅ **Textareas** — Long form fields (cover letters, descriptions)
✅ **Select Dropdowns** — Location, category, experience dropdowns
✅ **Checkboxes** — Terms of service, consent checkboxes
✅ **Radio Buttons** — Gender, employment type selections
✅ **Compound Forms** — Salesforce, Workday, SAP, BambooHR

❌ **Excluded Fields**
- File uploads (privacy)
- CAPTCHA (security)
- Aadhar numbers (privacy)
- Custom verification fields

## Troubleshooting

### Fields Not Filling
**Problem:** Form fields remain empty after clicking "Fill Form"

**Solutions:**
1. Ensure your resume has complete data (no empty fields)
2. Check Groq API key is valid (Settings → Test API Key)
3. Try refreshing the page and filling again
4. Some forms require accepting terms before filling — do that first

### "Invalid API Key" Error
**Problem:** API key rejected by Groq

**Solutions:**
1. Go to [console.groq.com](https://console.groq.com)
2. Create a free account
3. Copy your API key from the dashboard
4. Paste fresh key in ResumeFlow Settings
5. Click "Test API Key" to verify

### Certain Fields Still Unfilled
**Problem:** Complex or custom fields not auto-filled

**Solutions:**
1. These require context the AI needs to infer
2. Confirmation panel appears — review and accept suggested value
3. Or manually fill with your data (quick 10 seconds)

### Extension Not Loading (Firefox Only)
**Problem:** Extension disappeared after restart

**Solution:**
- Firefox temporary add-ons unload on restart
- Go to `about:debugging#/runtime/this-firefox` and reload

### Address Fields Not Mapping (ZIP, City, State)
**Problem:** Location fields show "unmapped" or stay empty

**Solutions:**
1. Ensure your resume profile has complete address:
   - Street address
   - City
   - State/Province
   - Postal/ZIP code
   - Country
2. Check form field labels are clear (not abbreviated)
3. Try re-filling the form

**Pro Tip:** The extension uses deterministic matching for address fields — exact labels matter. If form says "Postal Code", resume must have pinCode filled.

## API Key Setup (Groq)

Groq provides **free tier** with generous limits:

1. Go to [console.groq.com](https://console.groq.com)
2. Sign up with email
3. Click **API Keys** in dashboard
4. Click **Create API Key**
5. Copy the key
6. Paste into ResumeFlow Settings
7. Click **Test API Key** ✓

**Free tier includes:**
- 20K tokens/minute on `llama-3.1-8b-instant`
- 6K tokens/minute on `llama3-8b-8192`
- Perfect for form filling (50-500 tokens per form)

## Privacy & Security

🔒 **Your data is safe:**
- Only your resume + form field labels sent to Groq
- Form values NOT sent to any external server
- Sensitive fields (Aadhar) always skipped
- No analytics, no tracking, no selling data
- Extension runs entirely in your browser
- Full source code available for audit

## Download & Installation

### Option 1: Quick Install (Recommended)
1. Download `ResumeFlow.zip` from [Releases](https://github.com/vikraman111/ResumeFlow-Extension/releases)
2. Extract anywhere
3. Follow Chrome/Firefox setup above
4. Done! ✓

### Option 2: Clone from GitHub
```bash
git clone https://github.com/vikraman111/ResumeFlow-Extension.git
cd ResumeFlow-Extension
# Load the 'resumeflow' folder as unpacked extension
```

### Option 3: Build & Package
```bash
# Coming soon: npm package for automated setup
# For now, manual folder loading works perfectly
```

## For Developers

### Project Structure
```
resumeflow/
├── manifest.json           # Extension configuration
├── background/
│   └── background.js       # Background service worker
│                           # - API calls to Groq
│                           # - Field mapping logic
│                           # - Deterministic matchers
├── content/
│   ├── content.js         # Runs on every page
│   │                       # - Scans form fields
│   │                       # - Fills detected fields
│   │                       # - Shows UI feedback
│   └── content.css        # Styling for highlights
├── popup/
│   ├── popup.html         # Popup UI
│   ├── popup.js           # Popup logic
│   └── popup.css          # Popup styling
├── options/
│   ├── options.html       # Settings page
│   ├── options.js         # Settings logic
│   └── options.css        # Settings styling
├── icons/
│   ├── icon-16.png       # 16x16 icon
│   ├── icon-48.png       # 48x48 icon
│   └── icon-128.png      # 128x128 icon
└── README.md             # This file
```

### Tech Stack
- **Manifest V2** — Firefox & older Chrome compatibility
- **Vanilla JavaScript** — No frameworks, lightweight
- **Groq API** — Fast AI inference for form mapping
- **Chrome Storage API** — Secure local data persistence
- **Zero dependencies** — Pure JavaScript + browser APIs

### Contributing
Contributions welcome! Please:
1. Fork the repository
2. Create a feature branch
3. Test thoroughly (Chrome & Firefox)
4. Submit pull request with details

## Supported Browsers

| Browser | Support | Notes |
|---------|---------|-------|
| Chrome | ✅ Full | v90+, stable & Chromium-based |
| Firefox | ✅ Full | v60+, temporary add-on (reload after restart) |
| Edge | ✅ Full | Uses Chromium, same as Chrome |
| Safari | 🔄 Partial | Requires adapting code to Safari WebExtensions |
| Opera | ✅ Full | Built on Chromium |

## FAQ

**Q: Is it safe?**
A: Yes! Open source, no tracking, your data stays local. See Privacy & Security section.

**Q: Will it work on all websites?**
A: Most job application portals (LinkedIn, Indeed, company websites) — yes. Forms with heavy JavaScript frameworks may need manual tweaking.

**Q: Does it fill PDFs / custom forms?**
A: Not yet. Currently browser-based forms only. PDF support coming soon.

**Q: How many forms can I fill?**
A: Unlimited! Groq free tier handles 100+ forms/day easily.

**Q: Can I use it without Groq API?**
A: No, AI mapping requires Groq. But deterministic fields (address, contact, skills) work without API in future updates.

**Q: What if a form field is misspelled/weird?**
A: The confirmation panel shows up. You can review and accept/reject the suggestion.

## Roadmap

- [ ] Offline deterministic matching (no API for basic fields)
- [ ] Auto-fill option (fill on form detect)
- [ ] Cover letter AI generation
- [ ] PDF form support
- [ ] Multiple resume profiles
- [ ] Form history & analytics
- [ ] Sync resume across devices
- [ ] Claude/OpenAI backend support
- [ ] Dark mode
- [ ] Safari support

## Bug Reports & Feedback

Found a bug? Have a feature idea? **Please report it:**

📧 **Email:** s.p.vikraman0404@gmail.com
- Include form URL if bug is form-specific
- Describe what should happen vs what actually happened
- Include your browser & extension version

🐛 **GitHub Issues:** [Create an issue](https://github.com/vikraman111/ResumeFlow-Extension/issues)
- Label as `bug`, `feature-request`, or `documentation`
- Include browser console errors (F12 → Console tab)

## Credits & Attribution

**CreatedBy:** [Vikraman SP](https://github.com/vikraman111)

**GitHub:** [github.com/vikraman111](https://github.com/vikraman111)

**LinkedIn:** [linkedin.com/in/vikraman-sp](https://www.linkedin.com/in/vikraman-sp/)

**Email:** s.p.vikraman0404@gmail.com

## License

This project is **open source** under the MIT License. Feel free to:
- ✅ Use commercially
- ✅ Modify and distribute
- ✅ Use in private programs
- ❌ Claim ownership
- ❌ Remove attribution

See [LICENSE](LICENSE) for full terms.

## Changelog

### v2.0.0 (Current)
✅ Fixed location field mapping (City, State, Zip, Country)
✅ Improved skills matching with comma separation
✅ Removed "unmapped" placeholder from user fields
✅ Comprehensive deterministic field matchers
✅ Robust regex escaping for pattern matching
✅ Production-ready code quality
✅ Full README with Chrome & Firefox setup

### v1.0.0 (Initial Release)
- Basic form filling
- Groq API integration
- Resume storage
- Settings panel

---

**Made with ❤️ for job seekers. Apply faster, apply smarter.**

**Questions?** Email s.p.vikraman0404@gmail.com or create a GitHub issue.

**Star ⭐ the repo if you found it helpful!**
