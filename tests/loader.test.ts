import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { leavesPage, startPageLoader, PAGE_LOADING_EVENT, SHOW_DELAY_MS, GIVE_UP_MS } from '../src/lib/page-loader.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const HERE = 'https://designmusic-th.com/th/product?page=2';
const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };
const link = (href: string, over = {}) => ({ href, target: '', download: false, ...over });

test('a plain click on another page of the site counts as leaving the page', () => {
  assert.equal(leavesPage(click, link('https://designmusic-th.com/th/booking'), HERE), true);
  assert.equal(leavesPage(click, link('https://designmusic-th.com/th/product?page=3'), HERE), true);
  assert.equal(leavesPage(click, link('https://designmusic-th.com/th/booking', { target: '_self' }), HERE), true);
});

test('clicks that keep this page open never show the page loader', () => {
  const next = link('https://designmusic-th.com/th/booking');
  for (const over of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { defaultPrevented: true }])
    assert.equal(leavesPage({ ...click, ...over }, next, HERE), false, JSON.stringify(over));
  assert.equal(leavesPage(click, link(next.href, { target: '_blank' }), HERE), false);
  assert.equal(leavesPage(click, link(next.href, { download: true }), HERE), false);
  for (const href of [HERE + '#reviews', 'https://www.facebook.com/x', 'mailto:a@b.co', 'tel:+66850915959', 'https://designmusic-th.com/api/admin/royalty?format=csv', '', 'not a url'])
    assert.equal(leavesPage(click, link(href), HERE), false, href);
});

function setup(t: { mock: { timers: { enable: (o: object) => void } } }) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const win = new EventTarget() as EventTarget & { location: { href: string } };
  win.location = { href: HERE };
  const box = { hidden: true };
  startPageLoader(box as never, win as never);
  return { win, box };
}

test('the page loader waits a moment, so fast pages do not flash it, and gives up on its own', t => {
  const { win, box } = setup(t as never);
  win.dispatchEvent(new Event(PAGE_LOADING_EVENT));
  t.mock.timers.tick(SHOW_DELAY_MS - 1);
  assert.equal(box.hidden, true);
  t.mock.timers.tick(1);
  assert.equal(box.hidden, false);
  t.mock.timers.tick(GIVE_UP_MS);
  assert.equal(box.hidden, true);
});

test('coming back with the browser Back button clears the page loader', t => {
  const { win, box } = setup(t as never);
  win.dispatchEvent(new Event(PAGE_LOADING_EVENT));
  t.mock.timers.tick(SHOW_DELAY_MS);
  win.dispatchEvent(new Event('pageshow'));
  assert.equal(box.hidden, true);
});

test('choosing to stay on a page with unsaved changes clears the page loader', t => {
  const { win, box } = setup(t as never);
  win.dispatchEvent(new Event(PAGE_LOADING_EVENT));
  const leaving = new Event('beforeunload', { cancelable: true });
  leaving.preventDefault();
  win.dispatchEvent(leaving);
  t.mock.timers.tick(SHOW_DELAY_MS + 10);
  assert.equal(box.hidden, true);
});

test('both layouts carry the page loader', () => {
  for (const file of ['Layout', 'AdminLayout']) assert.match(read(`src/layouts/${file}.astro`), /<PageLoader /);
});

test('every section that waits for data shows the Design Music loader', () => {
  const account = ['AdminBookingCalendar', 'AdminCancellationQueue', 'AdminMonthlyDashboard', 'AdminPanel', 'AdminShippingQuotes', 'AdminShippingSettings', 'BookingManagementPanel',
    'CatalogManager', 'CatalogProductOrder', 'ConsentPanel', 'MarketingManager', 'OrderHistoryPanel', 'OrderPanel', 'ProfilePanel', 'RepairGuideEditor', 'RoyaltyManager', 'ShippingQuotes'].map(n => `account/${n}`);
  for (const name of [...account, 'ui/BookingForm', 'ui/RepairAvailability', 'ui/AddToCartButton', 'Navbar'])
    assert.match(read(`src/components/${name}.svelte`), /<BrandLoader /, name);
});
