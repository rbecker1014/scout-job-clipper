# Scout Job Clipper

Chrome extension to clip job postings directly to your Scout Jobs database. Supports LinkedIn, Indeed, Greenhouse, Lever, Workday, and generic job pages.

## Features

- **DOM scraping** for LinkedIn, Indeed, Greenhouse, Lever, and Workday
- **Claude AI fallback** when DOM scraping fails (uses Haiku 4.5)
- **Auto-extracts**: title, company, location, salary, job type, description, source
- **Duplicate detection** on save (matches title + company)
- One-click save to your Scout Jobs tracker

## Setup

1. Clone or download this repo
2. Edit `popup.js` and fill in your credentials at the top:
   ```js
   const SERVER_URL = 'https://your-scout-jobs-url.run.app';
   const AUTH_HEADER = 'Basic ' + btoa('user:password');
   const ANTHROPIC_API_KEY = 'sk-ant-...';
   ```
3. Load in Chrome:
   - Go to `chrome://extensions`
   - Enable **Developer mode** (toggle in top right)
   - Click **Load unpacked**
   - Select this folder

## Usage

1. Navigate to any job posting page
2. Click the Scout Job Clipper extension icon
3. Review the auto-extracted details
4. Click **Save to Jobs DB**
