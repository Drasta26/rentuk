// Builds the public guide pages in guides/ from rules.js, so the guides always say exactly what the app says.
// Run after any change to rules.js:  node scripts/make-guides.js   (a unit test fails if the pages are out of date).
// Plain HTML and CSS only: no scripts, no trackers, nothing loaded from other sites.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { VERIFIED, NATION_RULES } = require('../rules.js');

const SITE = 'https://rentuk.bimuti.com/';
const NATIONS = [
  ['england', 'England', 'england.html'],
  ['wales', 'Wales', 'wales.html'],
  ['scotland', 'Scotland', 'scotland.html'],
  ['ni', 'Northern Ireland', 'northern-ireland.html']
];
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// '18 December 2026' -> '2026-12-18', for structured data and <time>.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function isoDate(text) {
  const [d, m, y] = String(text).split(' ');
  const mi = MONTHS.indexOf(m);
  if (!(mi >= 0 && +d && +y)) throw new Error(`VERIFIED is not a date like "18 December 2026": ${text}`);
  return `${y}-${String(mi + 1).padStart(2, '0')}-${String(+d).padStart(2, '0')}`;
}
const YEAR = isoDate(VERIFIED).slice(0, 4);
// Structured data for search engines (JSON, never run). The page CSP blocks scripts; this one is data only.
const jsonLd = data => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
const how = i => i.kind === 'date' ? (i.months % 12 === 0 ? `Renew every ${i.months / 12 === 1 ? 'year' : i.months / 12 + ' years'}` : `Renew every ${i.months} months`) : 'One-off or ongoing';

function page({ file, title, description, body, crumbs }) {
  const url = `${SITE}guides/${file === 'index.html' ? '' : file}`;
  const trail = [['RentUK', SITE], ['Landlord checklists', `${SITE}guides/`], ...(crumbs || [])];
  const ld = jsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': file === 'index.html' ? 'CollectionPage' : 'Article',
        '@id': `${url}#page`,
        [file === 'index.html' ? 'name' : 'headline']: title.replace(/ · RentUK$/, ''),
        description,
        url,
        inLanguage: 'en-GB',
        dateModified: isoDate(VERIFIED),
        image: `${SITE}icons/og-image.png`,
        isAccessibleForFree: true,
        author: { '@type': 'Organization', name: 'RentUK', url: SITE },
        publisher: { '@type': 'Organization', name: 'RentUK', url: SITE, logo: { '@type': 'ImageObject', url: `${SITE}icons/icon-512.png` } }
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: trail.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item }))
      }
    ]
  });
  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article">
<meta property="og:url" content="${url}">
<meta property="og:site_name" content="RentUK">
<meta property="og:locale" content="en_GB">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${SITE}icons/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="RentUK: Your Rental, Calmly Sorted. Never miss rent, a repair or a legal check.">
<meta property="article:modified_time" content="${isoDate(VERIFIED)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${SITE}icons/og-image.png">
<meta name="theme-color" content="#eef1fc">
<link rel="icon" type="image/png" sizes="32x32" href="../icons/favicon-32.png">
<link rel="apple-touch-icon" href="../icons/apple-touch-icon.png">
<link rel="stylesheet" href="guide.css">
${ld}
</head>
<body>
<header class="top"><a class="logo" href="../"><img src="../icons/icon-192.png" alt="" width="28" height="28">RentUK</a><a class="btn" href="../?demo">Take a look</a></header>
<main>
${body}
<section class="card cta">
<h2>Keep these dates in one calm place</h2>
<p>RentUK is a free app for UK landlords. It tracks these checks, your rent and your repairs, and reminds you before anything runs out. Your property data stays on your own phone: no account, no tracking.</p>
<p><a class="btn" href="../?demo">Take a look</a> <a class="quiet" href="../?setup">or set up my property</a></p>
<p class="fine">Free for everyone, built by one person. If this guide helped, you can <a href="https://ko-fi.com/drasta_uk" rel="noopener">support RentUK on Ko-fi</a>.</p>
</section>
<p class="fine">Checked against official sources on <time datetime="${isoDate(VERIFIED)}">${esc(VERIFIED)}</time>. This is a simplified guide, not legal advice. Rules change often: read the official page linked under each item before you act, and get advice if you are unsure.</p>
</main>
<footer><a href="./">All guides</a> · ${NATIONS.map(n => `<a href="${n[2]}">${esc(n[1])}</a>`).join(' · ')}<br><a href="../">RentUK app</a> · <a href="https://github.com/Drasta26/rentuk/blob/main/PRIVACY.md">Privacy</a><br>Your app. Your data. Your choice. Made by <a href="https://bimuti.com/">Bimuti</a>.</footer>
</body>
</html>
`;
}

function nationPage([key, name, file]) {
  const r = NATION_RULES[key];
  const legal = r.items.filter(i => i.legal), good = r.items.filter(i => !i.legal);
  const item = i => `<article class="card">
<h3>${esc(i.label)}</h3>
<p class="tag">${i.legal ? 'Legal duty' : 'Good practice'} · ${esc(how(i))}${i.canNA ? ' · may not apply to every let' : ''}</p>
<p>${esc(i.detail)}</p>
<p><a href="${esc(i.url)}" rel="noopener">Read the official source</a></p>
</article>`;
  const body = `<h1>Landlord legal checklist for ${esc(name)}</h1>
<p class="lead">The ${legal.length} checks a private landlord in ${esc(name)} needs to keep up to date, in plain English, each with a link to the official source. Checked on ${esc(VERIFIED)}.</p>
<nav class="jump" aria-label="Other nations">${NATIONS.filter(n => n[0] !== key).map(n => `<a href="${n[2]}">${esc(n[1])}</a>`).join(' ')} <a href="./">All nations</a></nav>
<h2>The checks</h2>
${legal.map(item).join('\n')}
${good.length ? `<h2>Good practice</h2>\n${good.map(item).join('\n')}` : ''}
${r.upcoming.length ? `<h2>What’s changing</h2>
<section class="card"><p>Announced changes that are not in force yet:</p><ul>${r.upcoming.map(u => `<li>${esc(u)}</li>`).join('')}</ul></section>` : ''}`;
  return page({
    file,
    title: `Landlord legal checklist for ${name} (${YEAR}) · RentUK`,
    description: `Gas safety, EICR, EPC, deposit and more: the ${legal.length} legal checks for private landlords in ${name}, in plain English with official sources. Checked ${VERIFIED}.`,
    body,
    crumbs: [[name, `${SITE}guides/${file}`]]
  });
}

function indexPage() {
  const body = `<h1>Landlord legal checklists for the UK</h1>
<p class="lead">The rules for private landlords are different in each UK nation. Pick where your property is. Each guide lists the legal checks in plain English with a link to the official source. Checked on ${esc(VERIFIED)}.</p>
<div class="grid">${NATIONS.map(([key, name, file]) => `<a class="card pick" href="${file}"><strong>${esc(name)}</strong><span>${NATION_RULES[key].items.filter(i => i.legal).length} legal checks</span></a>`).join('')}</div>`;
  return page({
    file: 'index.html',
    title: `UK landlord legal checklists by nation (${YEAR}) · RentUK`,
    description: `What private landlords in England, Wales, Scotland and Northern Ireland must keep up to date: gas safety, EICR, EPC, deposits and more, with official sources. Free.`,
    body
  });
}

function build() {
  const out = { 'index.html': indexPage() };
  for (const n of NATIONS) out[n[2]] = nationPage(n);
  return out;
}

if (require.main === module) {
  const dir = path.join(__dirname, '..', 'guides');
  for (const [file, html] of Object.entries(build())) fs.writeFileSync(path.join(dir, file), html);
  console.log('Guides written to guides/');
}
module.exports = { build, NATIONS, isoDate };
