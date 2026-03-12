# Contributing to ResumeFlow

Thanks for your interest in contributing to ResumeFlow! This guide will help you get started.

## Code of Conduct

- Be respectful and inclusive
- No harassment or discrimination
- Constructive feedback only
- Help others learn and grow

## Getting Started

### 1. Fork & Clone
```bash
git clone https://github.com/YOUR_USERNAME/ResumeFlow-Extension.git
cd ResumeFlow-Extension
```

### 2. Create a Branch
```bash
git checkout -b feature/your-feature-name
# or
git checkout -b fix/issue-description
```

### 3. Test Your Changes

#### Chrome
1. Go to `chrome://extensions/`
2. Enable Developer Mode
3. Click "Load unpacked"
4. Select the `resumeflow` folder
5. Test thoroughly

#### Firefox
1. Go to `about:debugging#/runtime/this-firefox`
2. Click "Load Temporary Add-on"
3. Select `resumeflow/manifest.json`
4. Test thoroughly

### 4. Check the Console
Press F12 to open DevTools and check the Console tab for any errors.

## Areas for Contribution

### 🐛 Bug Fixes
- Check [Issues](https://github.com/vikraman111/ResumeFlow-Extension/issues) labeled `bug`
- Test the issue yourself
- Create a fix with clear commit messages
- Include test instructions in PR

### ✨ Features
- Check [Roadmap](README.md#roadmap) for planned features
- Discuss large changes in Issues first
- Keep features focused and modular
- Include documentation

### 📚 Documentation
- Fix typos or unclear sections
- Add more examples
- Create guides for common issues
- Improve code comments

### 🎨 UI/UX
- Improve popup design
- Settings page improvements
- Better visual feedback
- Accessibility enhancements

## Code Style

### JavaScript
- Use vanilla JavaScript (no frameworks)
- Clear variable names: `matchZipField()` not `mzf()`
- Comments for complex logic
- Use modern syntax (ES6) where supported

### Example
```javascript
// Good
function matchZipField(fieldLabel, resumeData) {
  // Check if field label contains zip-related keywords
  if (fieldLabel.toLowerCase().includes('zip') || 
      fieldLabel.toLowerCase().includes('postal')) {
    return (resumeData.personalInfo.zipCode || null);
  }
  return null;
}

// Bad
function m(l, r) {
  return l.toLowerCase().includes('z') ? r.z : null;
}
```

### Comments
```javascript
// === SECTION HEADERS ===
// Clear, uppercase headers for major sections

// Regular comments explain WHY, not WHAT
// The code already shows WHAT it does

// Complex logic gets step-by-step explanations
```

### No Dependencies
Keep it lightweight!
- ❌ Don't add npm packages
- ✅ Use browser APIs
- ✅ Use vanilla JavaScript

## Testing

### Manual Testing Checklist
Before submitting PR, test:

- [ ] Chrome: Extension loads without errors
- [ ] Firefox: Extension loads without errors
- [ ] Popup opens correctly
- [ ] Settings page loads
- [ ] Resume data saves and loads
- [ ] API key testing works
- [ ] Form detection works on sample form
- [ ] Form filling completes successfully
- [ ] No console errors in any view

### Browser Specific Testing
```
Chrome: Latest 2 versions
Firefox: Latest 2 versions
Edge: Latest version (Chromium-based)
```

## Commit Messages

Keep commits focused and descriptive:

```
✅ Good:
- "Fix zip field not matching postal code variations"
- "Add email validation in resume form"
- "Improve address field matchers with word boundaries"

❌ Bad:
- "fix bug"
- "changes"
- "work in progress"
```

## Pull Request Process

1. **Update Branch:** `git pull origin main`
2. **Push Changes:** `git push origin feature/your-feature`
3. **Create PR:** Use GitHub's PR interface
4. **PR Title:** Descriptive, starts with `[Feature]`, `[Fix]`, or `[Docs]`
5. **PR Description:**
   - What problem does it solve?
   - How does it solve it?
   - List testing steps
   - Include screenshots if UI changes

### Example PR Description
```markdown
## Problem
Zip field not filling on Salesforce forms because label variations weren't matched.

## Solution
Improved matchZip() function to handle:
- "ZIP Code"
- "Postal Code"  
- "PIN Code"
- "PIN"
- Regex pattern with word boundaries

## Testing
1. Create test form with various zip labels
2. Fill resume with zip = "600089"
3. Run extension on test form
4. ✅ All zip variations now fill correctly

## Files Changed
- background/background.js: matchZip() function (lines 431-445)
```

## Review Process

- Code review may take 3-7 days
- Reviewers may request changes
- Be open to feedback
- Iterate until approved

Once approved:
- PR will be merged into `main`
- Your changes go into next release
- You'll be credited in changelog

## Release Process

Releases happen approximately every 2 weeks:
- Bug fixes: immediate
- Features: accumulated and released together
- Hotfixes: separate release if critical

Version format: `v2.0.0` (major.minor.patch)

## Questions?

- 📧 Email: s.p.vikraman0404@gmail.com
- 💬 GitHub Issues: Ask in related issue
- 📋 Discussions: Start a discussion thread

## Development Resources

### Browser Extension APIs
- [Chrome Extension Docs](https://developer.chrome.com/docs/extensions/)
- [Firefox Add-ons Docs](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/)
- [MDN Web Docs](https://developer.mozilla.org/)

### Groq API
- [Groq Console](https://console.groq.com)
- [Groq API Docs](https://console.groq.com/docs)
- [Groq Models Guide](https://console.groq.com/keys)

### Testing Tools
- Chrome DevTools: F12
- Firefox DevTools: F12
- Network Monitor: DevTools → Network tab
- Console: DevTools → Console tab

## File Structure

```
resumeflow/
├── background/
│   └── background.js          # Main extension logic (DO NOT MODIFY LIGHTLY)
│       ├── Field matchers
│       ├── AI integration
│       ├── Storage handlers
│       └── Message listeners
├── content/
│   ├── content.js             # Form scanning & filling
│   └── content.css            # Visual highlights
├── popup/
│   ├── popup.html
│   ├── popup.js               # Resume data form
│   └── popup.css
├── options/
│   ├── options.html
│   ├── options.js             # Settings (API key)
│   └── options.css
├── icons/                     # Extension icons
├── manifest.json              # Configuration (IMPORTANT)
└── README.md
```

## Important Files (Be Careful!)

⚠️ **manifest.json**
- Extension configuration
- Permissions
- Versions
- Only modify if you understand what you're doing

⚠️ **background.js**
- Core logic
- Field matchers (deterministic)
- AI integration
- Changes here affect entire extension

✅ **content.js, popup.js, options.js**
- Safer to modify
- Good place for new features
- Test thoroughly

## Common Tasks

### Add a New Field Matcher
```javascript
// In background.js, buildAddressPreMap()
function matchCustomField(f) {
  var all = (f.label || '') + ' ' + (f.name || '');
  
  if (containsWord(all, 'custom') && resumeData.customField) {
    return resumeData.customField.trim();
  }
  return null;
}

// Then in the RUN MATCHERS section:
if (!value) value = matchCustomField(f);
```

### Add a New Resume Field
```javascript
// In manifest.json (optional, for UI)
// In popup.html, add input

// In background.js getDefaultResumeTemplate()
customField: ''

// In field matcher
if (!value) value = matchCustomField(f);
```

### Fix a Field Matching Bug
1. Identify the field label from error report
2. Write a matcher or improve existing one
3. Test with various label variations
4. Submit PR with test cases

## Thanks!

Your contributions make ResumeFlow better for everyone. We appreciate your time and effort! 🙏

---

**Happy coding!** 
Questions? Email s.p.vikraman0404@gmail.com
