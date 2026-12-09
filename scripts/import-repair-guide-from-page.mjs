#!/usr/bin/env node
// Copies the repair details customers see on /repair-services (all 4 languages) into the
// repair_guide table, so Studio admin -> Repair guide starts from the real page content.
//
// Usage (Node 24, from the project folder):
//   node scripts/import-repair-guide-from-page.mjs                 # dry run: read the live site, show the plan
//   node scripts/import-repair-guide-from-page.mjs --apply         # write the plan to Supabase
// Options:
//   --site=https://designmusic-th.com   page to read (default)
//   --from-source                       read src/pages/**/repair-services.astro instead of the live site
//   --env=.env                          file with SUPABASE_URL and SUPABASE_SECRET_KEY (default .env)
//   --bulletize-existing                also turn plain lines an admin already saved into "- " check items
//   --sql=supabase/scripts/repair_guide_from_page.sql
//                                       write a SQL script for the Supabase SQL Editor instead of
//                                       connecting to Supabase (no keys needed)
//
// Safety: only languages whose details are empty in the database are filled. Prices, names and
// show/hide settings are kept. Every write uses the row's version, so a concurrent admin edit wins.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { defaultRepairGuide, SAXOPHONE_REPAIR_INSTRUMENTS } from '../src/lib/repair-guide.ts';
import { parseRepairDetails } from '../src/lib/repair-details.ts';

const args = new Map(process.argv.slice(2).map(arg => {
  const [key, ...value] = arg.replace(/^--/, '').split('=');
  return [key, value.length ? value.join('=') : true];
}));
const apply = args.has('apply');
const fromSource = args.has('from-source');
const bulletizeExisting = args.has('bulletize-existing');
const site = String(args.get('site') ?? 'https://designmusic-th.com').replace(/\/$/, '');
const envFile = String(args.get('env') ?? '.env');
const sqlFile = args.has('sql') ? String(args.get('sql') === true ? 'supabase/scripts/repair_guide_from_page.sql' : args.get('sql')) : '';
if (existsSync(envFile)) process.loadEnvFile(envFile);

const locales = ['en', 'th', 'ja', 'zh-CN'];
const cards = [
  ...SAXOPHONE_REPAIR_INSTRUMENTS.flatMap(instrument =>
    ['basic', 'standard', 'overhaul'].map(service => ({ instrument, service, id: `saxophone-${service}` }))),
  { instrument: 'bassoon', service: 'standard', id: 'bassoon-standard' },
  { instrument: 'bassoon', service: 'overhaul', id: 'bassoon-overhaul' },
];

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function text(html) {
  return html
    .replace(/<svg[\s\S]*?<\/svg>/g, '')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) =>
      code[0] === '#' ? String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1)))
        : entities[code.toLowerCase()] ?? match)
    .split('\n').map(line => line.trim()).filter(Boolean).join('\n');
}

// Returns the card's details as admin text: check items become "- item" lines.
function cardDetails(html, id) {
  const start = html.search(new RegExp(`id=["']${id}["']`));
  if (start === -1) return undefined;
  const end = html.indexOf('card-actions', start);
  const card = html.slice(start, end === -1 ? undefined : end);
  const items = [...card.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(match => text(match[1])).filter(Boolean);
  if (items.length) return items.map(item => '- ' + item).join('\n');
  const paragraphs = [...card.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map(match => text(match[1])).filter(Boolean);
  return paragraphs.join('\n') || undefined;
}

async function pageHtml(locale, instrument) {
  const prefix = locale === 'en' ? '' : '/' + locale;
  if (fromSource) return readFileSync(`src/pages${prefix}/repair-services.astro`, 'utf8');
  const url = `${site}${prefix}/repair-services?instrument=${instrument}`;
  const response = await fetch(url, { headers: { 'cache-control': 'no-cache' } });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.text();
}

async function readPage() {
  const shown = new Map();
  for (const locale of locales) {
    const cache = new Map();
    for (const card of cards) {
      const pageKey = card.instrument === 'bassoon' ? 'alto' : card.instrument;
      if (!cache.has(pageKey)) cache.set(pageKey, await pageHtml(locale, pageKey));
      const details = cardDetails(cache.get(pageKey), card.id);
      const key = `${card.instrument}/${card.service}`;
      if (!shown.has(key)) shown.set(key, {});
      if (details) shown.get(key)[locale] = details;
    }
  }
  return shown;
}

function supabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error(`SUPABASE_URL and SUPABASE_SECRET_KEY are required (looked in ${envFile}).`);
  const headers = { apikey: key, 'content-type': 'application/json' };
  if (!key.startsWith('sb_secret_')) headers.authorization = `Bearer ${key}`;
  return async (path, init = {}) => {
    const response = await fetch(url.replace(/\/$/, '') + '/rest/v1/' + path, { ...init, headers: { ...headers, ...init.headers } });
    const body = await response.text();
    if (!response.ok) throw new Error(`Supabase ${path} ${response.status}: ${body.slice(0, 300)}`);
    return body ? JSON.parse(body) : null;
  };
}

const bulletize = value => value.split('\n').map(line => line.trim()).filter(Boolean)
  .map(line => (parseRepairDetails(line)[0]?.kind === 'list' ? line : '- ' + line)).join('\n');

async function main() {
  console.log(`Reading ${fromSource ? 'page source files' : site + '/repair-services'} in ${locales.join(', ')} …`);
  const shown = await readPage();
  if (sqlFile) return writeSql(shown);
  const db = supabase();
  const rows = await db('repair_guide?select=instrument,service,reference_price_thb,details,version,names,visible&limit=1000');
  const stored = new Map(rows.map(row => [`${row.instrument}/${row.service}`, row]));
  const defaults = new Map(defaultRepairGuide().map(entry => [`${entry.instrument}/${entry.service}`, entry]));

  const plan = [];
  for (const [key, pageDetails] of shown) {
    const row = stored.get(key);
    const fallback = defaults.get(key);
    if (!row && !fallback) continue;
    const details = { ...(row?.details ?? {}) };
    const changes = [];
    for (const locale of locales) {
      const current = details[locale]?.trim();
      const page = pageDetails[locale];
      if (!current && page) { details[locale] = page; changes.push(`${locale}: fill`); }
      else if (current && bulletizeExisting && bulletize(current) !== current) {
        details[locale] = bulletize(current); changes.push(`${locale}: bulletize`);
      } else if (!page && !current) changes.push(`${locale}: nothing on page`);
    }
    if (!changes.some(change => /fill|bulletize/.test(change))) continue;
    plan.push({
      key, details, changes,
      args: {
        p_instrument: key.split('/')[0], p_service: key.split('/')[1],
        p_reference_price_thb: row ? (row.reference_price_thb ?? row.referencePriceThb ?? null) : fallback.referencePriceThb,
        p_details: details, p_expected_version: row?.version ?? 0,
        p_names: row?.names ?? {}, p_visible: row?.visible ?? true,
      },
    });
  }

  if (!plan.length) { console.log('Nothing to import: every service already has details in all languages.'); return; }
  for (const item of plan) {
    console.log(`\n${item.key}  (${item.changes.join(', ')})`);
    for (const locale of locales) if (item.details[locale]) console.log(`  [${locale}] ${item.details[locale].replace(/\n/g, ' | ')}`);
  }
  if (!apply) { console.log(`\nDry run: ${plan.length} services would be updated. Re-run with --apply to write them.`); return; }

  let saved = 0;
  for (const item of plan) {
    const version = await db('rpc/admin_save_repair_service', { method: 'POST', body: JSON.stringify(item.args) });
    if (version === 0) console.warn(`skipped ${item.key}: changed by someone else since it was read; run again.`);
    else saved++;
  }
  console.log(`\nSaved ${saved} of ${plan.length} services.`);
}

const literal = value => "'" + String(value).replace(/'/g, "''") + "'";
function writeSql(shown) {
  const defaults = new Map(defaultRepairGuide().map(entry => [`${entry.instrument}/${entry.service}`, entry]));
  const values = [...shown].filter(([key, details]) => defaults.has(key) && Object.keys(details).length).map(([key, details]) => {
    const [instrument, service] = key.split('/');
    const price = defaults.get(key).referencePriceThb;
    return `  (${literal(instrument)}, ${literal(service)}, ${price ?? 'null'}, ${literal(JSON.stringify(details))}::jsonb)`;
  });
  const sql = `-- Repair guide details copied from ${fromSource ? 'the repair-services page source' : site + '/repair-services'} (en, th, ja, zh-CN).
-- Generated ${new Date().toISOString()} by scripts/import-repair-guide-from-page.mjs.
-- Paste into Supabase > SQL Editor and run. Safe to run more than once:
--   * fills only languages that are empty; text an admin already saved is kept
--   * keeps reference prices, service names and show/hide settings of saved rows
--   * services with no saved row get the page's default price
--   * bumps version only on rows it changes, so an open admin tab reloads instead of overwriting
-- Run it after the check-mark list update (commit 6967e0b) is deployed, otherwise customers see raw "- " lines.
begin;

with page (instrument, service, reference_price_thb, details) as (values
${values.join(',\n')}
)
insert into public.repair_guide as current (instrument, service, reference_price_thb, details, version)
select instrument, service, reference_price_thb, details, 1 from page
on conflict (instrument, service) do update
set details = excluded.details || coalesce((
      select jsonb_object_agg(key, value) from jsonb_each(current.details)
      where btrim(value #>> '{}') <> ''), '{}'::jsonb),
    version = current.version + 1
where (excluded.details || coalesce((
      select jsonb_object_agg(key, value) from jsonb_each(current.details)
      where btrim(value #>> '{}') <> ''), '{}'::jsonb)) is distinct from current.details;

-- Result: one row per service, with the languages now filled.
select instrument, service, reference_price_thb, visible, version,
       (select string_agg(key, ', ' order by key) from jsonb_object_keys(details) key) as languages
from public.repair_guide
where service in ('basic', 'standard', 'overhaul')
order by instrument, service;

commit;
`;
  mkdirSync(dirname(sqlFile), { recursive: true });
  writeFileSync(sqlFile, sql);
  console.log(`Wrote ${values.length} services to ${sqlFile}`);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
