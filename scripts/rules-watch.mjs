// Daily rules watcher. Run by .github/workflows/rules-watch.yml; never pushes to main.
// 1. Fetches every official source linked in rules.js, plus GOV.UK announcement feeds.
// 2. Compares the text with yesterday's copy (kept on the `rules-watch-state` branch, never deployed).
// 3. Nothing changed: stops quietly. Something changed: asks Claude whether rules.js needs an edit.
//    Edit needed: applies it, rebuilds the guides, bumps the app version, runs the tests and opens a
//    pull request with the source links. The owner reviews and merges; nothing goes live by itself.
//    Unclear, or no API key: opens an issue listing what changed instead.
// Env: GITHUB_TOKEN, GITHUB_REPOSITORY (set by Actions), ANTHROPIC_API_KEY (optional), DRY_RUN=1 (no PR, issue or
// saved state), STATE_FILE (local testing: keep state in this file).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const STATE_BRANCH = 'rules-watch-state';
const OWNER_LOGIN = 'Drasta26';
const MODEL = 'claude-opus-5-5';
const UA = 'RentUK-rules-watch/1.0 (+https://github.com/Drasta26/rentuk)';

// GOV.UK announcement feeds (Atom). Only entries that look relevant to letting count as a change.
export const FEEDS = [
  'https://www.gov.uk/search/news-and-communications.atom?keywords=landlords&order=updated-newest',
  'https://www.gov.uk/search/guidance-and-regulation.atom?keywords=private+rented+sector&order=updated-newest'
];
const RELEVANT = /landlord|tenan|renter|rented|letting|\brent\b|deposit|\bHMO\b|multiple occupation|energy performance|\bEPC\b|gas safety|electrical safety|smoke alarm|carbon monoxide|legionella|right to rent|housing standard/i;

// ---------- pure helpers (unit tested in tests/rules-watch.test.js) ----------

export function sourceUrls(rules) {
  const urls = new Set();
  const walk = v => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) (k === 'url' && typeof x === 'string') ? urls.add(x) : walk(x);
  };
  walk(rules.NATION_RULES);
  if (rules.RENT_INCREASE) urls.add(rules.RENT_INCREASE.url);
  return [...urls].sort();
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', pound: '£', hellip: '…' };
export function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

// Main readable text of an HTML page, one block per line.
export function pageText(html) {
  let h = html.replace(/<!--[\s\S]*?-->/g, '');
  const main = /<main\b[\s\S]*?<\/main>/i.exec(h) || /<div[^>]+id=["']content["'][\s\S]*$/i.exec(h) || /<body\b[\s\S]*<\/body>/i.exec(h);
  if (main) h = main[0];
  h = h.replace(/<(script|style|noscript|svg|nav|header|footer|form|button|template)\b[\s\S]*?<\/\1>/gi, ' ');
  h = h.replace(/<\/?(p|div|li|ul|ol|h[1-6]|tr|td|th|table|section|article|br|dt|dd|blockquote)\b[^>]*>/gi, '\n');
  h = decode(h.replace(/<[^>]+>/g, ' '));
  return h.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

// Relevant entries of an Atom feed, newest first, as "title | link" lines.
export function feedText(xml, max = 25) {
  const out = [];
  for (const m of xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)) {
    const e = m[0];
    const title = decode((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(e) || [])[1] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const summary = decode((/<summary[^>]*>([\s\S]*?)<\/summary>/i.exec(e) || [])[1] || '').replace(/<[^>]+>/g, ' ');
    const link = (/<link[^>]*href=["']([^"']+)["']/i.exec(e) || [])[1] || '';
    if (title && RELEVANT.test(title + ' ' + summary)) out.push(`${title} | ${link}`);
    if (out.length >= max) break;
  }
  return out.join('\n');
}

export const hash = s => createHash('sha256').update(s).digest('hex');

// Lines added and removed (order-insensitive; enough to show what changed).
export function lineDiff(oldText, newText) {
  const count = t => t.split('\n').reduce((m, l) => m.set(l, (m.get(l) || 0) + 1), new Map());
  const a = count(oldText), b = count(newText);
  const minus = (x, y) => [...x].flatMap(([l, n]) => Array(Math.max(0, n - (y.get(l) || 0))).fill(l));
  return { removed: minus(a, b), added: minus(b, a) };
}

// Apply exact find/replace edits; each `find` must appear exactly once.
export function applyEdits(text, edits) {
  for (const { find, replace } of edits) {
    const first = text.indexOf(find);
    if (!find || first < 0 || text.indexOf(find, first + 1) >= 0) throw new Error(`Edit text not found exactly once: ${find.slice(0, 80)}`);
    text = text.slice(0, first) + replace + text.slice(first + find.length);
  }
  return text;
}

export function ukDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' }).format(d);
}
export function isoDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d);
}

// Next release number: same day -> .N+1, new day -> .1
export function nextVersion(current, today) {
  const [day, n] = current.split('.');
  return day === today ? `${day}.${Number(n) + 1}` : `${today}.1`;
}

export function setVerified(rulesText, date) {
  const old = /const VERIFIED = '([^']+)';/.exec(rulesText)[1];
  return rulesText.replace(`const VERIFIED = '${old}';`, `const VERIFIED = '${date}';`).replace(`on ${old}.`, `on ${date}.`);
}

// The "shape" of a JS file: everything except the contents of strings, numbers, true/false/null, commas, comments and
// whitespace. An edit that keeps the shape only changed data (wording, dates, numbers, list items), so it is safe to
// load and test. Any other edit (new code, new keys, a function call) is not run; it goes to the owner as an issue.
export function codeShape(src) {
  let out = '', i = 0;
  const n = src.length;
  const skipString = (q, j) => { j++; while (j < n && src[j] !== q) { if (src[j] === '\\') j++; if (src[j] === '\n') return -1; j++; } return j < n ? j + 1 : -1; };
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === "'" || c === '"') { const e = skipString(c, i); if (e < 0) return null; out += 'S'; i = e; continue; }
    if (c === '`') {
      // Template: literal text counts as data, code inside ${ } counts as code.
      out += '`'; i++;
      while (i < n && src[i] !== '`') {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '$' && src[i + 1] === '{') {
          let depth = 1, j = i + 2;
          while (j < n && depth) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; if (depth) j++; }
          if (j >= n) return null;
          out += '${' + codeShape(src.slice(i + 2, j)) + '}'; i = j + 1; continue;
        }
        i++;
      }
      if (i >= n) return null;
      out += '`'; i++; continue;
    }
    out += c; i++;
  }
  return out.replace(/\b\d+(\.\d+)?\b/g, '').replace(/\b(true|false|null)\b/g, '').replace(/S/g, '').replace(/[\s,]+/g, '');
}

// ---------- side effects ----------

const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
const log = (...a) => console.log(...a);
const DRY = process.env.DRY_RUN === '1';
const REPO = process.env.GITHUB_REPOSITORY || 'Drasta26/rentuk';
const TOKEN = process.env.GITHUB_TOKEN;

async function fetchText(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/atom+xml;q=0.9,*/*;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
  return { status: r.status, body: r.ok ? await r.text() : '' };
}

// STATE_FILE (local testing only) keeps the state in a file instead of the branch.
function readState() {
  if (process.env.STATE_FILE) return fs.existsSync(process.env.STATE_FILE) ? JSON.parse(fs.readFileSync(process.env.STATE_FILE, 'utf8')) : { pages: {} };
  try {
    sh('git', ['fetch', '--quiet', '--depth=1', 'origin', STATE_BRANCH]);
    return JSON.parse(sh('git', ['show', `FETCH_HEAD:state.json`]));
  } catch { return { pages: {} }; }
}

function writeState(state) {
  if (process.env.STATE_FILE) return fs.writeFileSync(process.env.STATE_FILE, JSON.stringify(state));
  if (DRY) return log('[dry run] state not saved');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-state-'));
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state, null, 1) + '\n');
  fs.writeFileSync(path.join(dir, 'README.md'), 'Saved copies of the official pages that `scripts/rules-watch.mjs` watches. Written by the Rules watch workflow; not part of the app.\n');
  const g = args => sh('git', args, { cwd: dir });
  g(['init', '--quiet', '-b', STATE_BRANCH]);
  g(['add', '.']);
  g(['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit', '--quiet', '-m', `Rules watch state ${new Date().toISOString()}`]);
  g(['push', '--quiet', '--force', `https://x-access-token:${TOKEN}@github.com/${REPO}.git`, `HEAD:${STATE_BRANCH}`]);
}

async function gh(method, route, body) {
  if (DRY) { log(`[dry run] ${method} ${route}`, body ? JSON.stringify(body).slice(0, 2000) : ''); return {}; }
  const r = await fetch(`https://api.github.com/repos/${REPO}/${route}`, {
    method, headers: { authorization: `Bearer ${TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': UA, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(`GitHub ${method} ${route}: ${r.status} ${json.message || ''}`); e.status = r.status; throw e; }
  return json;
}

async function openIssue(title, body) {
  const issue = await gh('POST', 'issues', { title, body, assignees: [OWNER_LOGIN] });
  log('Opened issue', issue.html_url || '');
}

const SYSTEM = `You keep RentUK's rules.js in step with official UK letting law. rules.js lists each nation's legal duties for private landlords (England, Wales, Scotland, Northern Ireland), in plain UK English, each linked to an official source; "upcoming" lists announced changes not yet in force.
You are given the current rules.js and the official pages or GOV.UK announcements whose text changed since yesterday (lines removed and added, plus the page's full current text).
Decide:
- "none": the change does not affect anything rules.js says (layout, wording, unrelated content). This is the usual answer.
- "edit": rules.js is now wrong, incomplete or out of date because of this change, and the official text is clear. Give the smallest exact edits. Each "find" must be copied character for character from rules.js and appear in it exactly once. Keep the existing style, field names and wording rules: plain English, no "compliant", informational only. Move items from "upcoming" into the rules only when the official text says they are now in force. Do not change VERIFIED; the script does that.
- "check": something relevant changed but it is unclear or needs a person's judgement (for example a consultation, a date not yet confirmed, or a page that moved or disappeared).
Never invent law. Only use what the official text says. "summary" is 1 to 3 short plain-English sentences for the owner, saying what changed and what the edit does.`;

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['action', 'summary', 'edits'],
  properties: {
    action: { type: 'string', enum: ['none', 'edit', 'check'] },
    summary: { type: 'string' },
    edits: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['find', 'replace', 'source_url'], properties: { find: { type: 'string' }, replace: { type: 'string' }, source_url: { type: 'string' } } } }
  }
};

async function askClaude(rulesText, changes) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic();
  const parts = changes.map(c => `## ${c.url}\n### Lines removed\n${c.removed.join('\n') || '(none)'}\n### Lines added\n${c.added.join('\n') || '(none)'}\n### Full current text\n${c.text}${c.extra ? `\n### Linked announcement pages\n${c.extra}` : ''}`).join('\n\n');
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'high', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: `Today is ${ukDate()}.\n\n# rules.js\n\`\`\`js\n${rulesText}\n\`\`\`\n\n# Changed official pages\n${parts}` }]
  });
  if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') throw new Error(`Claude stopped: ${response.stop_reason}`);
  const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('');
  log('Claude usage:', JSON.stringify(response.usage));
  return JSON.parse(text);
}

function changeList(changes) {
  return changes.map(c => `- ${c.url}${c.status ? ` (HTTP ${c.status})` : ''}\n${[...c.removed.slice(0, 8).map(l => `  - removed: ${l.slice(0, 200)}`), ...c.added.slice(0, 8).map(l => `  - added: ${l.slice(0, 200)}`)].join('\n')}`).join('\n');
}

// Commands that run the edited rules.js get no tokens or keys in their environment.
const SAFE_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TOKEN|KEY|SECRET|PASSWORD/i.test(k)));

async function openRulesPR(result, changes) {
  const rulesPath = path.join(ROOT, 'rules.js');
  const before = fs.readFileSync(rulesPath, 'utf8');
  let rules = applyEdits(before, result.edits);
  rules = setVerified(rules, ukDate());
  // The edit comes from an AI reading web pages, so it is never run unless it changed data only (see codeShape).
  const shape = codeShape(rules);
  if (!shape || shape !== codeShape(before)) throw new Error('the drafted edit changes code, not only text, dates or numbers, so it was not applied');
  fs.writeFileSync(rulesPath, rules);
  sh('node', ['-e', `require(${JSON.stringify(rulesPath)})`], { env: SAFE_ENV }); // must still load
  sh('node', ['scripts/make-guides.js'], { env: SAFE_ENV });
  // Bump the app version so installed apps fetch the new rules.
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const oldV = /const VERSION = '([^']+)';/.exec(sw)[1];
  const newV = nextVersion(oldV, isoDate());
  for (const f of ['sw.js', 'index.html']) {
    const p = path.join(ROOT, f);
    fs.writeFileSync(p, fs.readFileSync(p, 'utf8').split(oldV).join(newV));
  }
  let tests = 'passed';
  try { sh('npm', ['test', '--silent'], { env: SAFE_ENV }); } catch (e) { tests = 'FAILED'; log(e.stdout, e.stderr); }

  const branch = `rules-update/${isoDate()}-${process.env.GITHUB_RUN_ID || 'local'}`;
  const sources = [...new Set([...result.edits.map(e => e.source_url), ...changes.map(c => c.url)])];
  const body = `**What changed:** ${result.summary}\n\n**Sources:**\n${sources.map(u => `- ${u}`).join('\n')}\n\n**Tests:** unit tests ${tests} in the watch job. GitHub does not start the Tests workflow for pull requests opened by a workflow, so before merging open Actions → Tests → Run workflow and pick branch \`${branch}\`. App version ${newV}; "checked on" date set to ${ukDate()}.\n\nDrafted automatically by the daily rules watch with Claude. Please read the change and the source before merging: merging puts it live.`;
  if (DRY) { log('[dry run] would open PR on', branch, '\n', body, '\n', sh('git', ['diff', '--stat'])); return; }
  const git = args => sh('git', ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', ...args]);
  git(['checkout', '-b', branch]);
  git(['add', 'rules.js', 'guides', 'sw.js', 'index.html']);
  git(['commit', '--quiet', '-m', `Rules update ${ukDate()}: ${result.summary.slice(0, 60)}`]);
  git(['push', '--quiet', 'origin', branch]);
  const title = `Rules update ${ukDate()}${tests === 'FAILED' ? ' (tests failed, do not merge)' : ''}`;
  try {
    const pr = await gh('POST', 'pulls', { title, head: branch, base: 'main', body, draft: tests === 'FAILED' });
    log('Opened PR', pr.html_url);
    await gh('POST', `issues/${pr.number}/assignees`, { assignees: [OWNER_LOGIN] }).catch(e => log(e.message));
    await gh('POST', `pulls/${pr.number}/requested_reviewers`, { reviewers: [OWNER_LOGIN] }).catch(e => log(e.message));
  } catch (e) {
    // Repo setting "Allow GitHub Actions to create pull requests" is off: give the owner a one-tap link instead.
    log(e.message);
    await openIssue(title, `${body}\n\nThe change is ready on branch \`${branch}\`. Tap to open it as a pull request: https://github.com/${REPO}/compare/main...${branch}?expand=1`);
  }
}

async function main() {
  const rules = require(path.join(ROOT, 'rules.js'));
  const state = readState();
  const today = new Date().toISOString();
  const urls = [...sourceUrls(rules), ...FEEDS];
  const changes = [], broken = [];

  for (const url of urls) {
    const prev = state.pages[url];
    let res;
    try { res = await fetchText(url); } catch (e) { res = { status: 0, body: '', error: e.message }; }
    if (!res.body) {
      const fails = (prev?.fails || 0) + 1;
      log(`! ${url}: ${res.status || res.error}`);
      state.pages[url] = { ...(prev || {}), fails };
      // A source that is gone (404/410) or failing for 3 days running needs a person: its link in rules.js may be stale.
      if ((res.status === 404 || res.status === 410 || fails === 3) && !prev?.reported) { broken.push({ url, status: res.status || res.error }); state.pages[url].reported = true; }
      continue;
    }
    const text = FEEDS.includes(url) ? feedText(res.body) : pageText(res.body);
    const h = hash(text);
    if (!prev?.hash) { log(`+ ${url}: first copy saved`); }
    else if (prev.hash !== h) {
      const d = lineDiff(prev.text || '', text);
      log(`* ${url}: changed (${d.added.length} lines added, ${d.removed.length} removed)`);
      const change = { url, text, prev, ...d };
      if (FEEDS.includes(url)) {
        // Read the new announcements themselves (up to 5) so Claude can judge them.
        const links = d.added.map(l => l.split(' | ')[1]).filter(u => u && u.startsWith('https://www.gov.uk/')).slice(0, 5);
        const pages = [];
        for (const link of links) { try { const r = await fetchText(link); if (r.body) pages.push(`#### ${link}\n${pageText(r.body).slice(0, 20000)}`); } catch {} }
        change.extra = pages.join('\n\n');
        if (!d.added.length) { log('  (only entries dropped off the feed; ignored)'); state.pages[url] = { hash: h, text, checked: today }; continue; }
      }
      changes.push(change);
    } else log(`= ${url}`);
    state.pages[url] = { hash: h, text, checked: today };
  }

  if (broken.length) await openIssue(`Rules watch: ${broken.length} official source link(s) not loading`,
    `These links in rules.js did not load. The page may have moved, so the rule may need a new source.\n\n${broken.map(b => `- ${b.url} (${b.status})`).join('\n')}\n\nAsk Claude in the project to check and fix them.`);

  if (!changes.length) { writeState(state); log('No changes.'); return; }

  if (!process.env.ANTHROPIC_API_KEY) {
    await openIssue(`Rules watch: ${changes.length} official page(s) changed`, `These official pages changed. Ask Claude in the project to check whether RentUK's rules need an update.\n\n${changeList(changes)}\n\n(Add the ANTHROPIC_API_KEY secret and future changes are drafted as a pull request automatically.)`);
    writeState(state);
    return;
  }

  let result;
  try { result = await askClaude(fs.readFileSync(path.join(ROOT, 'rules.js'), 'utf8'), changes); }
  catch (e) {
    // Keep yesterday's copy of these pages so tomorrow's run tries again.
    log('Claude step failed:', e.message);
    for (const c of changes) state.pages[c.url] = c.prev;
    writeState(state);
    throw e;
  }
  log('Claude says:', result.action, '-', result.summary);

  if (result.action === 'edit' && result.edits.length) {
    try { await openRulesPR(result, changes); }
    catch (e) { log(e.message); await openIssue(`Rules watch: update needed but could not be drafted`, `**What changed:** ${result.summary}\n\n${changeList(changes)}\n\nAsk Claude in the project to make this update. (Reason: ${e.message})`); }
  } else if (result.action === 'check') {
    await openIssue(`Rules watch: please check a rule change`, `**What changed:** ${result.summary}\n\n${changeList(changes)}\n\nAsk Claude in the project to look at this with you.`);
  }
  writeState(state);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e); process.exit(1); });
