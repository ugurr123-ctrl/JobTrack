# Tavriqelo JobTrack – Job Application Tracker

Save job listings and track every application in one place.

Local-only Chrome Manifest V3 extension built with React, TypeScript, and Vite. All data stays in `chrome.storage.local` with no account required, no external API calls, and no background browsing tracking.

## Install & Build

```bash
npm install
npm run lint
npm test
npm run build
```

`npm run build` outputs the loadable Chrome extension into `dist/` and automatically verifies that `manifest.json`, `popup.html`, `dashboard.html`, icons (`16`, `32`, `48`, `128` px), and all referenced JS/CSS bundles exist inside `dist/` with no external CDN links.

## Load in Chrome

1. Open `chrome://extensions` in Google Chrome.
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked**.
4. Select the `dist` directory from this project.
5. Pin **Tavriqelo JobTrack** to the Chrome toolbar and click the icon on any job listing to save it, or click **Open dashboard** to manage your applications.

## Permissions Used

- `storage`: Stores job applications locally in `chrome.storage.local`.
- `activeTab`: Grants temporary access to the active tab only when you click the extension icon.
- `scripting`: Reads `schema.org` `JobPosting` JSON-LD and page title on-demand when the popup opens.
