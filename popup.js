// --- CONFIGURE THESE ---
const SERVER_URL = 'YOUR_SERVER_URL';           // e.g. 'https://scout-jobs-xxx.a.run.app'
const AUTH_HEADER = 'Basic ' + btoa('USER:PASS'); // e.g. 'scout:yourpassword'
const ANTHROPIC_API_KEY = 'YOUR_ANTHROPIC_API_KEY';

function inferJobType(location) {
  const l = (location || "").toLowerCase();
  if (l.includes("remote")) return "Remote";
  if (l.includes("hybrid")) return "Hybrid";
  if (location && location.trim()) return "On-site";
  return "";
}

// Try DOM scraping first
async function scrapeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ['scraper.js'],
  });
  return results?.[0]?.result || { url: tab.url, title: tab.title };
}

// Grab raw page text for Claude fallback
async function getPageText() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => (document.body.innerText || '').substring(0, 30000),
  });
  return { text: results?.[0]?.result || '', url: tab.url };
}

// Use Claude to extract job details from raw page text
async function extractWithClaude(pageText) {
  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 4096,
      messages: [{
        role: 'user',
        content: `Extract job posting details from the following page text. Return ONLY valid JSON (no markdown, no code fences) with these fields (use empty string if not found):

{"title": "", "company": "", "location": "", "job_type": "", "salary": "", "industry": "", "description": "", "source": ""}

Field instructions:
- title: job title
- company: company name
- location: city/state/country (include "Remote" if applicable)
- job_type: one of "Remote", "Hybrid", "On-site", or ""
- salary: salary/compensation if listed
- industry: industry if apparent
- description: the FULL job description text, preserving all details, requirements, and qualifications
- source: "linkedin", "indeed", "greenhouse", "lever", "workday", or "direct"

Page text:
${pageText}`
      }]
    })
  });

  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Claude API ${resp.status}: ${err}`);
  }

  const result = await resp.json();
  const text = result.content[0].text;
  console.log('Claude raw response:', text);

  // Try direct parse first
  try { return JSON.parse(text); } catch (_) {}

  // Strip markdown code fences if present
  const stripped = text.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
  try { return JSON.parse(stripped); } catch (_) {}

  // Try to extract JSON object with a non-greedy match
  const jsonMatch = stripped.match(/\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/);
  if (jsonMatch) {
    try { return JSON.parse(jsonMatch[0]); } catch (_) {}
  }

  throw new Error('Could not parse Claude response: ' + text.substring(0, 200));
}

function populate(job) {
  document.getElementById("f-url").value         = job.url || "";
  document.getElementById("f-title").value       = job.title || "";
  document.getElementById("f-company").value     = job.company || "";
  document.getElementById("f-location").value    = job.location || "";
  document.getElementById("f-salary").value      = job.salary || "";
  document.getElementById("f-notes").value       = job.notes || "";
  document.getElementById("f-description").value = job.description || "";

  const src = job.source || "direct";
  document.getElementById("f-source").value = src;
  document.getElementById("source-badge").textContent = src;

  const jt = job.job_type || inferJobType(job.location);
  document.getElementById("f-job-type").value = jt;
}

function showStatus(msg, type) {
  const el = document.getElementById("status-msg");
  el.textContent = msg;
  el.className = `status-msg ${type}`;
}

// Check if scrape got meaningful data
function scrapeHasData(job) {
  return (job.title && job.title.length > 2) || (job.company && job.company.length > 2);
}

async function save() {
  const title   = document.getElementById("f-title").value.trim();
  const company = document.getElementById("f-company").value.trim();
  if (!title || !company) {
    showStatus("Title and Company are required.", "err");
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const body = {
    url:         document.getElementById("f-url").value.trim() || tab.url,
    title,
    company,
    location:    document.getElementById("f-location").value.trim(),
    job_type:    document.getElementById("f-job-type").value,
    salary:      document.getElementById("f-salary").value.trim(),
    source:      document.getElementById("f-source").value,
    status:      document.getElementById("f-status").value,
    notes:       document.getElementById("f-notes").value.trim(),
    description: document.getElementById("f-description").value.trim(),
  };

  document.getElementById("btn-save").disabled = true;
  document.getElementById("btn-save").textContent = "Saving…";

  try {
    const res = await fetch(`${SERVER_URL}/api/clip`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": AUTH_HEADER
      },
      body: JSON.stringify(body),
    });

    const data = await res.json();
    if (res.status === 409) {
      showStatus(`Duplicate: ${data.message}`, "err");
      document.getElementById("btn-save").disabled = false;
      document.getElementById("btn-save").textContent = "Save to Jobs DB";
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    showStatus(`Saved! Industry: ${data.industry || "?"}  Distance: ${data.distance_miles != null ? data.distance_miles + " mi" : "?"}`, "ok");
    document.getElementById("btn-save").textContent = "Saved!";
    setTimeout(() => window.close(), 2500);
  } catch (e) {
    showStatus(`Error: ${e.message}`, "err");
    document.getElementById("btn-save").disabled = false;
    document.getElementById("btn-save").textContent = "Save to Jobs DB";
  }
}

document.getElementById("btn-save").addEventListener("click", save);
document.getElementById("btn-cancel").addEventListener("click", () => window.close());

// Auto-infer job type when location changes
document.getElementById("f-location").addEventListener("input", e => {
  const jt = inferJobType(e.target.value);
  if (jt) document.getElementById("f-job-type").value = jt;
});

// Boot — try DOM scraping first, fall back to Claude
(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabUrl = tab?.url || '';

  // Step 1: Try DOM scraping
  let job = null;
  try {
    job = await scrapeTab();
  } catch (e) {
    console.warn("DOM scrape failed:", e.message);
  }

  if (job && scrapeHasData(job)) {
    document.getElementById("loading").style.display = "none";
    document.getElementById("form").style.display = "";
    populate(job);
    return;
  }

  // Step 2: DOM scraping returned nothing useful — try Claude
  document.getElementById("loading").textContent = "Extracting with Claude AI…";

  let pageText = '';
  try {
    const result = await getPageText();
    pageText = result.text;
  } catch (e) {
    console.warn("Page text extraction failed:", e.message);
  }

  if (pageText) {
    try {
      const extracted = await extractWithClaude(pageText);
      extracted.url = tabUrl;

      document.getElementById("loading").style.display = "none";
      document.getElementById("form").style.display = "";
      populate(extracted);
      return;
    } catch (e) {
      console.error("Claude extraction failed:", e.message);
    }
  }

  // Step 3: Both failed — show form for manual entry
  console.error("Both DOM scraping and Claude extraction failed");
  document.getElementById("loading").textContent = "Auto-extract failed. Fill in manually.";
  document.getElementById("form").style.display = "";
  document.getElementById("f-url").value = tabUrl;
})();
