// Builds dist/chrome and dist/firefox from src/ (no dependencies).
// Usage: node scripts/build.mjs [--zip]
import { cpSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const SHARED_BG = ['common/api.js', 'common/profile.js', 'common/providers.js'];

const base = {
  manifest_version: 3,
  name: 'ResumeFlow — Job Application Autofill',
  short_name: 'ResumeFlow',
  version: pkg.version,
  description: 'Fill Indian job applications in one click from your saved profile. Optional AI: Groq, OpenAI, Claude, OpenRouter, Gemini or local.',
  icons: { 16: 'icons/icon16.png', 48: 'icons/icon48.png', 128: 'icons/icon128.png' },
  action: {
    default_popup: 'popup/popup.html',
    default_title: 'ResumeFlow — autofill this application',
    default_icon: { 16: 'icons/icon16.png', 48: 'icons/icon48.png' }
  },
  permissions: ['storage', 'unlimitedStorage', 'activeTab', 'scripting'],
  host_permissions: ['<all_urls>'],
  options_ui: { page: 'options/options.html', open_in_tab: true },
  commands: {
    'fill-form': {
      suggested_key: { default: 'Alt+Shift+F' },
      description: 'Autofill the job application on this page'
    }
  }
};

const targets = {
  chrome: {
    ...base,
    minimum_chrome_version: '110',
    background: { service_worker: 'background/background.js' }
  },
  firefox: {
    ...base,
    background: { scripts: [...SHARED_BG, 'background/background.js'] },
    browser_specific_settings: {
      gecko: {
        id: 'resumeflow@extension',
        strict_min_version: '140.0',
        // Nothing leaves the browser unless the user turns on a cloud AI provider; then Firefox asks for consent.
        data_collection_permissions: { required: ['none'], optional: ['personallyIdentifyingInfo', 'websiteContent'] }
      },
      gecko_android: { strict_min_version: '142.0' }
    }
  }
};

if (base.description.length > 132) throw new Error('Chrome limits description to 132 chars');

const zip = process.argv.includes('--zip');
for (const [name, manifest] of Object.entries(targets)) {
  const out = join(root, 'dist', name);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(join(root, 'src'), out, { recursive: true });
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`built dist/${name}`);
  if (zip) {
    const file = join(root, 'dist', `resumeflow-${name}-${pkg.version}.zip`);
    if (existsSync(file)) rmSync(file);
    execFileSync('zip', ['-qr', file, '.'], { cwd: out });
    console.log(`zipped ${file.replace(root + '/', '')}`);
  }
}
