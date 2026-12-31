/**
 * Fetch open-license (CC0 / CC BY / CC BY-SA / Public Domain) landmark facade
 * photos from the official Wikimedia Commons MediaWiki API into
 * public/textures/landmarks/<slug>.jpg plus CREDITS.md.
 *
 * Uses zero external dependencies (Node fetch + built-in macOS `sips` resize).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT_DIR = path.join(ROOT, 'public/textures/landmarks');
const CREDITS_FILE = path.join(OUT_DIR, 'CREDITS.md');

const API = 'https://commons.wikimedia.org/w/api.php';
const UA = 'Kerala3D-LandmarkTextures/1.0 (https://github.com/kerala3d; open-license educational 3D map)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TARGETS = [
  {
    slug: 'santa-cruz-basilica',
    label: 'Santa Cruz Cathedral Basilica, Fort Kochi',
    categories: ['Category:Santa Cruz Basilica, Kochi'],
    queries: ['Santa Cruz Cathedral Basilica Kochi', 'Santa Cruz Basilica Fort Kochi'],
  },
  {
    slug: 'st-francis-church',
    label: 'St. Francis Church, Fort Kochi',
    categories: ['Category:St. Francis Church, Kochi'],
    queries: ['St. Francis Church Fort Kochi', 'Saint Francis Church Kochi'],
  },
  {
    slug: 'bastion-bungalow',
    label: 'Bastion Bungalow, Fort Kochi',
    categories: ['Category:Bastion Bungalow, Fort Kochi', 'Category:Bastion Bungalow'],
    queries: ['Bastion Bungalow Fort Kochi', 'Bastion Bungalow Kochi'],
  },
  {
    slug: 'aspinwall-house',
    label: 'Aspinwall House, Fort Kochi',
    categories: ['Category:Aspinwall House, Fort Kochi', 'Category:Aspinwall House'],
    queries: ['Aspinwall House Fort Kochi', 'Aspinwall House Kochi'],
  },
  {
    slug: 'mattancherry-palace',
    label: 'Mattancherry Palace (Dutch Palace), Kochi',
    categories: ['Category:Mattancherry Palace'],
    queries: ['Mattancherry Palace Kochi', 'Dutch Palace Mattancherry'],
  },
  {
    slug: 'paradesi-synagogue',
    label: 'Paradesi Synagogue, Jew Town, Kochi',
    categories: ['Category:Paradesi Synagogue, Kochi'],
    queries: ['Paradesi Synagogue Kochi', 'Jew Town Synagogue Kochi'],
  },
  {
    slug: 'chinese-fishing-nets',
    label: 'Chinese Fishing Nets, Fort Kochi',
    categories: ['Category:Chinese fishing nets in Kochi', 'Category:Chinese fishing nets'],
    queries: ['Chinese fishing nets Fort Kochi', 'Chinese fishing nets Kochi'],
  },
  {
    slug: 'princess-street',
    label: 'Princess Street, Fort Kochi',
    categories: ['Category:Roads in Fort Kochi', 'Category:Buildings in Fort Kochi'],
    queries: ['Princess Street Fort Kochi', 'Fort Kochi street'],
  },
  {
    slug: 'cok-terminal-3',
    label: 'Cochin International Airport Terminal 3 (COK)',
    categories: ['Category:Cochin International Airport'],
    queries: ['Cochin International Airport Terminal 3', 'Cochin International Airport'],
  },
  {
    slug: 'cok-solar',
    label: 'Cochin International Airport Solar Power Plant',
    categories: ['Category:Solar power plant in Cochin International Airport', 'Category:Cochin International Airport'],
    queries: ['Solar panels for Cochin International Airport', 'Cochin International Airport solar'],
  },
  {
    slug: 'jln-stadium',
    label: 'Jawaharlal Nehru International Stadium, Kaloor, Kochi',
    categories: ['Category:Jawaharlal Nehru Stadium, Kochi'],
    queries: ['Jawaharlal Nehru Stadium Kochi', 'Kaloor Stadium Kochi'],
  },
];

function stripHtml(str = '') {
  return String(str)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isAllowedLicense(ext = {}) {
  const shortName = stripHtml(ext.LicenseShortName?.value || '');
  const code = stripHtml(ext.License?.value || '').toLowerCase();
  const combined = `${shortName} ${code}`.toLowerCase();
  if (!combined.trim()) return false;
  if (/\b(nc|nd|non-commercial|noderivs|fair use|copyrighted|non-free|all rights reserved)\b/.test(combined)) {
    return false;
  }
  return /(cc0|cc-zero|public domain|\bpd\b|cc[\s-]?by([\s-]?sa)?\b)/.test(combined);
}

function scoreCandidate(page, query) {
  const info = page.imageinfo?.[0];
  if (!info) return -999;
  const mime = info.mime || '';
  if (mime !== 'image/jpeg') return -999;
  const w = info.width || 0;
  const h = info.height || 0;
  if (w < 640 || h < 400) return -999;
  if (!isAllowedLicense(info.extmetadata)) return -999;

  const title = (page.title || '').toLowerCase();
  const desc = stripHtml(info.extmetadata?.ImageDescription?.value || '').toLowerCase();
  const text = `${title} ${desc}`;

  // Skip maps, plaques, logos, interiors, graves, portraits when looking for exterior facades
  if (/\b(logo|map|coat of arms|flag|diagram|plan|plaque|board|signage|stamp|ticket|boarding|portrait|selfie|grave|tomb|memorial stone|painting|drawing|engraving|sketch|statue|altar|pulpit|ceiling|mural|staircase|corridor)\b/.test(title)) {
    return -50;
  }

  let score = 0;
  // Prefer landscape orientation suitable for architectural facades
  const ratio = w / h;
  if (ratio >= 1.2 && ratio <= 1.85) score += 25;
  else if (ratio > 1.0 && ratio <= 2.1) score += 12;
  else score -= 10;

  if (w >= 1200) score += 15;
  else if (w >= 900) score += 8;

  // Prefer matching query keywords in title
  const words = query.toLowerCase().split(/\s+/).filter((x) => x.length > 2 && x !== 'exterior' && x !== 'sunset');
  for (const word of words) {
    if (title.includes(word)) score += 10;
    else if (desc.includes(word)) score += 3;
  }

  if (/(exterior|facade|front|building|view|outside|terminal 3|clock tower|solar)/.test(text)) score += 8;
  if (/(interior|inside|hall|museum exhibit)/.test(title)) score -= 18;
  if (/(night|dark)/.test(title)) score -= 6;
  return score;
}

async function apiJson(params) {
  const url = `${API}?${new URLSearchParams({ format: 'json', origin: '*', ...params })}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
      clearTimeout(timer);
      if (res.status === 429) {
        await sleep(2500 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      clearTimeout(timer);
      if (attempt === 2) throw err;
      await sleep(1200 * (attempt + 1));
    }
  }
}

async function downloadFile(url, outPath) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 35000);
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
      clearTimeout(timer);
      if (res.status === 429) {
        await sleep(3000 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 10_000) throw new Error(`Suspiciously small image (${buf.length} bytes)`);
      fs.writeFileSync(outPath, buf);
      return buf.length;
    } catch (err) {
      clearTimeout(timer);
      if (attempt === 2) throw err;
      await sleep(1500 * (attempt + 1));
    }
  }
}

function getJpegDimensions(filePath) {
  try {
    const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', filePath], { encoding: 'utf8' });
    const w = Number(out.match(/pixelWidth:\s*(\d+)/)?.[1] || 0);
    const h = Number(out.match(/pixelHeight:\s*(\d+)/)?.[1] || 0);
    return { w, h };
  } catch {
    return { w: 0, h: 0 };
  }
}

function resizeIfWide(filePath, maxPx = 1024) {
  const dims = getJpegDimensions(filePath);
  if (dims.w > maxPx || dims.h > maxPx) {
    try {
      execFileSync('sips', ['-Z', String(maxPx), '-s', 'formatOptions', '84', filePath], { stdio: 'ignore' });
      return getJpegDimensions(filePath);
    } catch {
      return dims;
    }
  }
  return dims;
}

async function fetchBestForTarget(target) {
  const candidates = new Map();

  // 1. Curated Wikimedia Commons category members (highest relevance, zero search throttle)
  for (const cat of (target.categories || [])) {
    const data = await apiJson({
      action: 'query',
      generator: 'categorymembers',
      gcmtitle: cat,
      gcmtype: 'file',
      gcmlimit: '30',
      prop: 'imageinfo',
      iiprop: 'url|size|mime|extmetadata',
      iiurlwidth: '1024',
    });
    const pages = Object.values(data?.query?.pages || {});
    for (const page of pages) {
      const s = scoreCandidate(page, target.queries[0] || target.label);
      if (s <= -50) continue;
      // Extra boost for solar match on cok-solar
      const titleL = (page.title || '').toLowerCase();
      if (target.slug === 'cok-solar' && !titleL.includes('solar')) continue;
      if (target.slug === 'cok-terminal-3' && titleL.includes('solar')) continue;
      const bonus = (target.slug === 'princess-street' && /(princess|road|street|lane|cafe|kashi|colonial)/.test(titleL))
        ? 30
        : (target.slug === 'princess-street' && /cannon|emmanuel|sign/.test(titleL))
          ? -30
          : 0;
      const prev = candidates.get(page.pageid);
      if (!prev || s + bonus > prev.score) {
        candidates.set(page.pageid, { page, score: s + bonus, query: cat });
      }
    }
    await sleep(600);
    if (candidates.size >= 4) break;
  }

  // 2. Full-text search fallback (without restrictive filetype:bitmap)
  if (candidates.size < 2) {
    for (const query of target.queries) {
      const data = await apiJson({
        action: 'query',
        generator: 'search',
        gsrnamespace: '6',
        gsrlimit: '15',
        gsrsearch: query,
        prop: 'imageinfo',
        iiprop: 'url|size|mime|extmetadata',
        iiurlwidth: '1024',
      });
      const pages = Object.values(data?.query?.pages || {});
      for (const page of pages) {
        const s = scoreCandidate(page, query);
        if (s <= -50) continue;
        const titleL = (page.title || '').toLowerCase();
        if (target.slug === 'cok-solar' && !titleL.includes('solar')) continue;
        if (target.slug === 'cok-terminal-3' && titleL.includes('solar')) continue;
        const prev = candidates.get(page.pageid);
        if (!prev || s > prev.score) {
          candidates.set(page.pageid, { page, score: s, query });
        }
      }
      await sleep(850);
      if (candidates.size >= 3) break;
    }
  }

  const ranked = Array.from(candidates.values()).sort((a, b) => b.score - a.score);
  if (!ranked.length) return { ok: false, target, reason: 'No open-license JPEG match found' };

  const outPath = path.join(OUT_DIR, `${target.slug}.jpg`);
  for (const pick of ranked.slice(0, 4)) {
    const info = pick.page.imageinfo[0];
    const dlUrl = info.thumburl || info.url;
    try {
      await downloadFile(dlUrl, outPath);
      const dims = resizeIfWide(outPath, 1024);
      const bytes = fs.statSync(outPath).size;
      const ext = info.extmetadata || {};
      return {
        ok: true,
        slug: target.slug,
        file: `${target.slug}.jpg`,
        label: target.label,
        title: pick.page.title,
        author: stripHtml(ext.Artist?.value || 'Unknown author'),
        license: stripHtml(ext.LicenseShortName?.value || ext.License?.value || 'Open license'),
        sourceUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(pick.page.title)}`,
        description: stripHtml(ext.ImageDescription?.value || '').slice(0, 140),
        width: dims.w || info.thumbwidth || info.width,
        height: dims.h || info.thumbheight || info.height,
        bytes,
        score: pick.score,
      };
    } catch (err) {
      console.warn(`  [${target.slug}] candidate failed (${pick.page.title}): ${err.message}`);
      await sleep(700);
    }
  }
  return { ok: false, target, reason: 'All top candidates failed download' };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const results = [];
  const skipped = [];

  for (const target of TARGETS) {
    process.stdout.write(`Fetching ${target.slug}... `);
    try {
      const res = await fetchBestForTarget(target);
      if (res.ok) {
        results.push(res);
        console.log(`OK (${res.width}x${res.height}, ${(res.bytes / 1024).toFixed(0)} KB, ${res.license}) — ${res.title}`);
      } else {
        skipped.push(res);
        console.log(`SKIPPED (${res.reason})`);
      }
    } catch (err) {
      skipped.push({ target, reason: err.message });
      console.log(`ERROR (${err.message})`);
    }
    await sleep(450);
  }

  const lines = [
    '# Landmark Facade Textures — Wikimedia Commons Credits',
    '',
    'All photos in this directory were fetched via the official Wikimedia Commons MediaWiki API (`scripts/fetch-landmark-photos.mjs`) under open licenses (`CC0`, `CC BY`, `CC BY-SA`, or `Public Domain`).',
    '',
    '| File | Landmark | Wikimedia Commons Title | Author | License | Dimensions | Source |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const r of results) {
    const clean = (v) => String(v || '').replace(/\|/g, '\\|');
    lines.push(
      `| \`${r.file}\` | ${clean(r.label)} | ${clean(r.title)} | ${clean(r.author)} | ${clean(r.license)} | ${r.width}×${r.height} | [Commons](${r.sourceUrl}) |`,
    );
  }
  if (skipped.length) {
    lines.push('', '## Skipped / Unavailable', '');
    for (const s of skipped) lines.push(`- \`${s.target.slug}\` (${s.target.label}): ${s.reason}`);
  }
  lines.push('');

  fs.writeFileSync(CREDITS_FILE, lines.join('\n'));
  console.log(`\nDone: ${results.length}/${TARGETS.length} downloaded, ${skipped.length} skipped. Credits written to public/textures/landmarks/CREDITS.md`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
