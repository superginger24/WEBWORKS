#!/usr/bin/env node
/*
  Prospecting: finds independent Napa County businesses (from OpenStreetMap's
  open data) and checks each one's website for objective signs it needs work.

  Usage:
    npm run leads                 audit and write leads/napa-leads.csv + .json
    npm run leads -- --refresh    re-download the business list first

  Results go to the leads/ folder, which is git-ignored so the list is never
  published with the site. Scores are a starting point: look at a site
  yourself before contacting the business.
*/
const fs = require('fs');
const path = require('path');

const OUT_DIR = path.join(__dirname, '..', 'leads');
const CACHE = path.join(OUT_DIR, '.businesses.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';
const THIS_YEAR = new Date().getFullYear();

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const QUERY = `[out:json][timeout:120];
area["name"="Napa County"]["admin_level"="6"]["boundary"="administrative"]->.a;
(
  nwr(area.a)["name"]["shop"];
  nwr(area.a)["name"]["craft"];
  nwr(area.a)["name"]["office"];
  nwr(area.a)["name"]["healthcare"];
  nwr(area.a)["name"]["amenity"~"^(restaurant|cafe|bar|pub|dentist|veterinary|clinic|doctors|car_wash|fast_food|childcare|studio|ice_cream|car_rental|events_venue|kindergarten|driving_school)$"];
  nwr(area.a)["name"]["tourism"~"^(hotel|motel|guest_house|gallery|apartment)$"];
  nwr(area.a)["name"]["leisure"~"^(fitness_centre|sports_centre|dance|golf_course|marina)$"];
);
out tags center;`;

const SOCIAL = /(^|\.)(facebook|instagram|yelp|tripadvisor|linkedin|twitter|x|opentable|doordash|grubhub|google|goo)\.(com|gl)$/i;
const NOT_A_PROSPECT = /^(government|ngo|association|diplomatic|political_party|religion|foundation|charity)$/;

async function loadBusinesses(refresh) {
  if (!refresh && fs.existsSync(CACHE)) return JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  process.stderr.write('Downloading Napa County businesses from OpenStreetMap...\n');
  let data, lastError;
  // The public servers are often at capacity and ask clients to back off and retry.
  for (const wait of [0, 10, 30, 60]) {
    if (wait) { process.stderr.write(`OpenStreetMap is busy, retrying in ${wait}s...\n`); await new Promise(res => setTimeout(res, wait * 1000)); }
    for (const server of OVERPASS) {
      try {
        const r = await fetch(server, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'webworks-prospecting/1.0' },
          body: 'data=' + encodeURIComponent(QUERY)
        });
        if (!r.ok) throw new Error('status ' + r.status);
        data = JSON.parse(await r.text());
        break;
      } catch (e) { lastError = e; }
    }
    if (data) break;
  }
  if (!data) throw new Error('OpenStreetMap request failed (' + lastError.message + '). Try again in a few minutes.');
  const list = data.elements.map(e => e.tags);
  fs.writeFileSync(CACHE, JSON.stringify(list));
  return list;
}

function toBusiness(t) {
  const kind = t.shop || t.craft || t.office || t.healthcare || t.amenity || t.tourism || t.leisure || '';
  let site = (t.website || t['contact:website'] || t.url || '').trim().split(/[;\s]/)[0];
  if (site && !/^https?:\/\//i.test(site)) site = 'http://' + site;
  const address = [[t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '), t['addr:city']].filter(Boolean).join(', ');
  return {
    name: t.name.trim(),
    type: kind.replace(/_/g, ' '),
    site,
    phone: t.phone || t['contact:phone'] || '',
    email: t.email || t['contact:email'] || '',
    address,
    chain: Boolean(t.brand || t['brand:wikidata'] || t.operator || t.network),
    excluded: NOT_A_PROSPECT.test(t.office || '')
  };
}

function host(url) {
  try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; }
}

async function get(url, ms = 20000) {
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, {
      redirect: 'follow', signal: ctl.signal,
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-US,en;q=0.9' }
    });
    const text = await r.text();
    return { ok: r.ok, status: r.status, url: r.url, text, ms: Date.now() - t0 };
  } catch (e) {
    const code = (e.cause && (e.cause.code || (e.cause.cause && e.cause.cause.code))) || e.name || 'ERROR';
    return { ok: false, status: 0, url, text: '', ms: Date.now() - t0, err: String(code) };
  } finally { clearTimeout(timer); }
}

// Fetch once more before calling a site broken, so a network blip isn't reported as a dead site.
// Directory links often point at a page that has since moved, so fall back to the homepage.
async function getWithRetry(url) {
  let r = await get(url);
  if (!r.ok && !(r.status && r.status < 500)) {
    await new Promise(res => setTimeout(res, 1500));
    r = await get(url);
  }
  if (r.status === 404 || r.status === 410) {
    const root = new URL(url).origin + '/';
    if (root !== url) {
      const home = await get(root);
      if (home.ok) return { ...home, movedFrom: url };
    }
  }
  if (r.ok && /^http:/i.test(r.url)) r.httpsWorks = (await get(r.url.replace(/^http:/i, 'https:'))).ok;
  return r;
}

function audit(r, biz) {
  const found = []; let score = 0;
  const add = (pts, why) => { score += pts; found.push(why); };
  // Library licence banners inside scripts carry old copyright years and stray tags.
  const h = r.text.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, ' ');
  const raw = r.text;
  const CONFIRM = ' Confirm the business is still operating and has no newer site before contacting.';
  const title = (h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [, ''])[1].replace(/\s+/g, ' ').trim();

  const plain = h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  if (/domain registration has expired|this domain (name )?has expired|ConnectYourDomain|account (has been )?suspended/i.test(plain) && raw.length < 60000)
    return { score: 7, status: 'lapsed', found: ['website is offline: the domain has expired or is no longer connected to a site.' + CONFIRM] };
  // Some firewalls answer scripts with a block page (sometimes with a 200 status); that says nothing about the real site.
  if (/^(403|401)\b|forbidden|access denied|just a moment|attention required|are you (a )?human|captcha/i.test(title) && raw.length < 60000)
    return { score: -1, status: 'unknown', found: ['could not check automatically (site blocks scripts)'] };

  if (!r.ok) {
    if (r.err === 'ENOTFOUND') return { score: 6, status: 'dead', found: ['listed website address no longer exists (domain does not resolve).' + CONFIRM] };
    if (/CERT|SSL|ERR_TLS|SELF_SIGNED|ALTNAME/i.test(r.err || '')) return { score: 6, status: 'broken', found: ['security certificate is expired or issued for another site, so browsers show a full-page warning.' + CONFIRM] };
    if (r.err === 'ECONNREFUSED') return { score: 5, status: 'broken', found: ['website refuses connections (appears to be down).' + CONFIRM] };
    if (r.status === 404 || r.status === 410) return { score: 5, status: 'broken', found: ['website returns "not found" (' + r.status + '), including its homepage.' + CONFIRM] };
    if (r.status === 500 || r.status === 502) return { score: 5, status: 'broken', found: ['website returns a server error (' + r.status + ')'] };
    // 401/403/429/503, Cloudflare 52x, dropped sockets and timeouts are usually bot protection, not a bad site.
    return { score: -1, status: 'unknown', found: ['could not check automatically (' + (r.status || r.err) + ')'] };
  }

  const finalHost = host(r.url);
  if (SOCIAL.test(finalHost)) return { score: 7, status: 'social-only', found: ['no website of its own: the listed "website" is a ' + finalHost.split('.')[0] + ' page'] };
  if (/domain (is|may be) for sale|buy this domain|this domain is parked|sedoparking|hugedomains|parkingcrew|bodis\.com|godaddy\.com\/forsale|afternic/i.test(raw))
    return { score: 6, status: 'parked', found: ['domain is parked or for sale: there is no live website at the listed address.' + CONFIRM] };
  if (r.movedFrom) found.push('note: the listed page no longer exists, so the homepage was checked instead');
  if (finalHost && host(biz.site) && finalHost.split('.').slice(-2).join('.') !== host(biz.site).split('.').slice(-2).join('.'))
    found.push('note: redirects to a different domain (' + finalHost + ')');

  if (!/^https:/i.test(r.url)) {
    if (r.httpsWorks) add(1, 'does not send visitors to the secure (HTTPS) version of the site');
    else add(3, 'no HTTPS (browsers label the site "Not secure")');
  }
  if (!/<meta[^>]+name=["']?viewport/i.test(h)) add(4, 'no mobile viewport tag (not built for phones)');
  const years = [...h.matchAll(/(?:&copy;|©|copyright)[^<]{0,40}?(19\d\d|20\d\d)(?:\s*[-–]\s*(20\d\d))?/gi)]
    .map(m => parseInt(m[2] || m[1], 10)).filter(y => y <= THIS_YEAR);
  if (years.length && Math.max(...years) <= THIS_YEAR - 3) add(3, 'footer copyright stuck at ' + Math.max(...years));
  if (/proudly created with\s*(<[^>]+>\s*)*wix|this site was designed with the\s*(<[^>]+>\s*)*wix|powered by\s*(<[^>]+>\s*)*(weebly|godaddy)/i.test(h)) add(2, 'still shows the website builder\'s default template footer');
  if ((h.match(/<table[^>]*(width|cellpadding|cellspacing|border)=/gi) || []).length >= 3) add(3, 'table-based layout (1990s/2000s-style build)');
  if ((h.match(/<font[\s>]|<center>|<marquee|<frameset|<blink/gi) || []).length >= 3) add(3, 'obsolete HTML tags (font/center/marquee/frames)');
  if (/swfobject|\.swf["'?]|shockwave-flash/i.test(raw)) add(4, 'Flash content (no longer runs in any browser)');
  if (/jquery[-./]?(1\.[0-9]\b|1\.[0-9]\.|2\.)/i.test(raw)) add(1, 'very old jQuery version');
  if (/under construction|coming soon|website is being (re)?built/i.test(h) && h.length < 30000) add(3, 'looks unfinished ("coming soon"/"under construction")');
  if (r.ms > 5000) add(2, 'slow to respond (' + (r.ms / 1000).toFixed(1) + 's)');
  const nameWords = biz.name.toLowerCase().match(/[a-z]{4,}/g) || [];
  if (!title) add(1, 'missing page title');
  else if (/^(home|welcome|untitled|index)\b/i.test(title)) add(1, 'generic page title: "' + title.slice(0, 40) + '"');
  else if (nameWords.length && !nameWords.some(w => title.toLowerCase().includes(w))) add(1, 'page title does not mention the business: "' + title.slice(0, 40) + '"');
  if (!/<meta[^>]+name=["']?description/i.test(h)) add(1, 'no meta description (weak Google listing)');
  if (!/og:image/i.test(h)) add(1, 'no social share image');
  const imgs = [...h.matchAll(/<img\b[^>]*>/gi)].map(m => m[0]);
  const noAlt = imgs.filter(t => !/\balt=/i.test(t)).length;
  if (imgs.length >= 5 && noAlt / imgs.length > 0.6) add(1, noAlt + ' of ' + imgs.length + ' images missing alt text');
  const builder = /wix\.com|wixstatic/i.test(raw) ? 'Wix' : /squarespace/i.test(raw) ? 'Squarespace'
    : /wsimg\.com|godaddysites|websites\.godaddy/i.test(raw) ? 'GoDaddy builder' : /weebly/i.test(raw) ? 'Weebly'
    : /wp-content/i.test(raw) ? 'WordPress' : /shopify/i.test(raw) ? 'Shopify' : '';
  if (/GoDaddy|Weebly/.test(builder)) add(2, 'built on a basic DIY builder (' + builder + ')');

  const mail = (raw.match(/mailto:([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i) || [])[1];
  return { score, status: 'live', found, title: title.slice(0, 70), builder, siteEmail: mail || '' };
}

const csv = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const all = (await loadBusinesses(process.argv.includes('--refresh'))).filter(t => t.name).map(toBusiness);

  // The same business is often mapped more than once, and a site shared by several
  // differently named places usually means a chain or a directory rather than an owner's site.
  const seen = new Set();
  const independents = all.filter(b => {
    const key = b.name.toLowerCase() + '|' + host(b.site);
    if (b.chain || b.excluded || seen.has(key)) return false;
    seen.add(key); return true;
  });
  const namesPerHost = {};
  independents.forEach(b => { const h = host(b.site); if (h) (namesPerHost[h] = namesPerHost[h] || new Set()).add(b.name); });
  const targets = independents.filter(b => b.site && (SOCIAL.test(host(b.site)) || namesPerHost[host(b.site)].size === 1));

  process.stderr.write(`${all.length} businesses, ${independents.length} independent, auditing ${targets.length} websites `);
  const out = [];
  const queue = targets.slice();
  async function worker() {
    while (queue.length) {
      const biz = queue.shift();
      const r = SOCIAL.test(host(biz.site)) ? { ok: true, url: biz.site, text: '', ms: 0 } : await getWithRetry(biz.site);
      const a = audit(r, biz);
      out.push({ ...biz, finalUrl: r.url, ...a, email: biz.email || a.siteEmail || '' });
      process.stderr.write('.');
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  process.stderr.write('\n');

  out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  fs.writeFileSync(path.join(OUT_DIR, 'napa-leads.json'), JSON.stringify(out, null, 2));
  const cols = ['score', 'name', 'type', 'address', 'phone', 'email', 'site', 'status', 'builder', 'issues'];
  const rows = out.filter(o => o.score >= 0).map(o => cols.map(c => csv(c === 'issues' ? o.found.join('; ') : o[c])).join(','));
  fs.writeFileSync(path.join(OUT_DIR, 'napa-leads.csv'), [cols.join(','), ...rows].join('\r\n') + '\r\n');

  for (const o of out.filter(x => x.score >= 4)) {
    console.log(`\n[${o.score}] ${o.name}${o.type ? ' (' + o.type + ')' : ''}  ${o.site}`);
    if (o.phone || o.address) console.log('    ' + [o.address, o.phone].filter(Boolean).join('  |  '));
    o.found.forEach(f => console.log('    - ' + f));
  }
  const unknown = out.filter(o => o.score < 0).length;
  console.log(`\n${out.filter(o => o.score >= 4).length} likely leads of ${out.length} sites checked (${unknown} could not be checked automatically).`);
  console.log('Full list: ' + path.relative(process.cwd(), path.join(OUT_DIR, 'napa-leads.csv')));
})().catch(e => { console.error(e.message || e); process.exit(1); });
