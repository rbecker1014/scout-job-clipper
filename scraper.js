/**
 * scraper.js — injected into the active tab to extract job details.
 * Handles LinkedIn, Indeed, Greenhouse, Lever, Workday, and generic pages.
 */
(function () {
  const url = location.href;
  const host = location.hostname;

  function text(sel, root) {
    const el = (root || document).querySelector(sel);
    return el ? el.innerText.trim() : "";
  }

  function meta(name) {
    const el = document.querySelector(`meta[property="${name}"], meta[name="${name}"]`);
    return el ? (el.getAttribute("content") || "").trim() : "";
  }

  function jsonLd() {
    try {
      const scripts = [...document.querySelectorAll('script[type="application/ld+json"]')];
      for (const s of scripts) {
        const d = JSON.parse(s.textContent);
        const jobs = [d, ...(d["@graph"] || [])].filter(x => x["@type"] === "JobPosting");
        if (jobs.length) return jobs[0];
      }
    } catch (_) {}
    return null;
  }

  function salaryFromText(txt) {
    const m = txt.match(/\$[\d,]+(?:\.\d+)?[Kk]?\s*[-–—]\s*\$[\d,]+(?:\.\d+)?[Kk]?(?:\s*(?:\/yr|per year|a year|annually))?/i)
             || txt.match(/\$[\d,]+[Kk](?:\+)?(?:\s*(?:\/yr|per year|a year|annually))?/i)
             || txt.match(/\$[\d,]{4,}(?:\s*(?:\/yr|per year|a year|annually))?/i);
    return m ? m[0].trim() : "";
  }

  // ── LinkedIn ────────────────────────────────────────────────────────────────
  if (host.includes("linkedin.com")) {
    return {
      title:    text("h1.jobs-unified-top-card__job-title, h1.t-24"),
      company:  text(".jobs-unified-top-card__company-name a, .jobs-unified-top-card__company-name"),
      location: text(".jobs-unified-top-card__bullet, .jobs-unified-top-card__workplace-type"),
      salary:   salaryFromText(text(".jobs-unified-top-card__job-insight--salary, .compensation")),
      description: text(".jobs-description__content, .jobs-box__html-content"),
      url,
      source: "linkedin",
    };
  }

  // ── Indeed ──────────────────────────────────────────────────────────────────
  if (host.includes("indeed.com")) {
    return {
      title:    text('[data-testid="jobsearch-JobInfoHeader-title"], h1.jobsearch-JobInfoHeader-title'),
      company:  text('[data-testid="inlineHeader-companyName"] a, .icl-u-lg-mr--sm'),
      location: text('[data-testid="job-location"], .icl-IconedList-item'),
      salary:   salaryFromText(text('#salaryInfoAndJobType, .salary-snippet-container')),
      description: text('#jobDescriptionText'),
      url,
      source: "indeed",
    };
  }

  // ── Greenhouse ──────────────────────────────────────────────────────────────
  if (host.includes("greenhouse.io") || url.includes("boards.greenhouse")) {
    return {
      title:    text("h1.app-title"),
      company:  meta("og:site_name") || text(".company-name"),
      location: text(".location"),
      salary:   salaryFromText(document.body.innerText),
      description: text("#content"),
      url,
      source: "greenhouse",
    };
  }

  // ── Lever ───────────────────────────────────────────────────────────────────
  if (host.includes("lever.co") || host.includes("jobs.lever.co")) {
    return {
      title:    text("h2"),
      company:  document.title.split(" - ").slice(-1)[0].trim(),
      location: text(".sort-by-time.posting-category"),
      salary:   salaryFromText(document.body.innerText),
      description: text(".section-wrapper.page-full-width"),
      url,
      source: "lever",
    };
  }

  // ── Workday ─────────────────────────────────────────────────────────────────
  if (host.includes("myworkdayjobs.com") || host.includes("workday.com")) {
    return {
      title:    text('[data-automation-id="jobPostingHeader"]'),
      company:  meta("og:site_name") || document.title.split("|").pop().trim(),
      location: text('[data-automation-id="locations"]'),
      salary:   salaryFromText(document.body.innerText),
      description: text('[data-automation-id="jobPostingDescription"]'),
      url,
      source: "workday",
    };
  }

  // ── Generic fallback ────────────────────────────────────────────────────────
  const ld = jsonLd();
  if (ld) {
    const hiringOrg = ld.hiringOrganization || {};
    const loc = ld.jobLocation;
    const locStr = loc
      ? [loc.address?.addressLocality, loc.address?.addressRegion].filter(Boolean).join(", ")
      : ld.jobLocationType === "TELECOMMUTE" ? "Remote" : "";
    const baseSalary = ld.baseSalary;
    const salaryStr = baseSalary
      ? `$${baseSalary.value?.minValue || baseSalary.value?.value || ""}${baseSalary.value?.maxValue ? " - $" + baseSalary.value.maxValue : ""}`
      : "";
    return {
      title:    ld.title || "",
      company:  hiringOrg.name || "",
      location: locStr,
      salary:   salaryStr,
      description: (ld.description || "").replace(/<[^>]+>/g, " ").trim(),
      url,
      source: "direct",
    };
  }

  // Generic fallback — structured search across common patterns
  const bodyText = document.body.innerText;

  // Title: specific job-title selectors first, then first h1, avoid pulling page/site title
  const titleSelectors = [
    "h1.job-title", "h1.position-title", "h1.posting-title", "h1.title",
    "[class*='job-title']", "[class*='jobTitle']", "[class*='position-title']",
    "[itemprop='title']", "h1",
  ];
  let title = "";
  for (const sel of titleSelectors) {
    const val = text(sel);
    if (val && val.length < 120) { title = val; break; }
  }
  // og:title is often "Job Title at Company — Site" — strip everything after " at " or " - "
  if (!title) {
    const og = meta("og:title");
    title = og ? og.split(/ at | [-|–—] /)[0].trim() : "";
  }

  // Company: try targeted selectors before og:site_name (which is the job board, not the employer)
  const companySelectors = [
    "[class*='company-name']", "[class*='companyName']", "[class*='employer']",
    "[class*='organization']", "[itemprop='hiringOrganization'] [itemprop='name']",
    "[itemprop='name']", ".company", ".employer",
  ];
  let company = "";
  for (const sel of companySelectors) {
    const val = text(sel);
    if (val && val.length < 80 && val !== title) { company = val; break; }
  }
  // Try og:title "Job Title at Company" pattern
  if (!company) {
    const og = meta("og:title") || "";
    const atMatch = og.match(/ at ([^|–—\n]+)/i);
    if (atMatch) company = atMatch[1].trim();
  }

  // Location
  const locSelectors = [
    "[class*='location']", "[class*='Location']", "[itemprop='addressLocality']",
    "[itemprop='jobLocation']", ".city", ".region", "[class*='address']",
  ];
  let jobLocation = "";
  for (const sel of locSelectors) {
    const val = text(sel);
    if (val && val.length < 80) { jobLocation = val; break; }
  }

  // Salary
  let salary = salaryFromText(bodyText);

  // Description: largest meaningful block
  const descSelectors = [
    "[class*='job-description']", "[class*='jobDescription']",
    "[class*='posting-description']", "[class*='job-detail']",
    "[class*='description']", "article", "main",
  ];
  let description = "";
  for (const sel of descSelectors) {
    const val = text(sel);
    if (val && val.length > 100) { description = val; break; }
  }

  return { title, company, location: jobLocation, salary, description, url, source: "direct" };
})();
