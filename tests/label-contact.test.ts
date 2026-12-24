import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { labelContact } from '../src/lib/label-contact.ts';
import { runCheckout } from '../src/lib/checkout-client.ts';
import { addCartItem, emptyCart, submitCart } from '../src/lib/cart-storage.ts';

test('outside Thailand the label needs a real phone number; an empty email falls back to the account email', () => {
  assert.deepEqual(labelContact({ phone: ' +81 90 1234 5678 ', email: ' a@b.co ' }, 'x@y.z', 'JP'), { phone: '+81 90 1234 5678', email: 'a@b.co' });
  assert.deepEqual(labelContact({ phone: '0850915959', email: '' }, 'x@y.z', 'JP'), { phone: '0850915959', email: 'x@y.z' });
  for (const bad of [{ phone: '', email: '' }, { phone: '123', email: '' }, { phone: 'call me', email: '' }, { phone: '0850915959', email: 'nope' }, { phone: '0850915959', email: 'a@b.co\nBcc: x@y.z' }, { phone: '0850915959' }, { phone: '0850915959', email: '', extra: 1 }, null, 'x'])
    assert.equal(labelContact(bad, 'x@y.z', 'JP'), null, JSON.stringify(bad));
});
test('inside Thailand the label takes a phone number and no email', () => {
  assert.deepEqual(labelContact({ phone: ' 085 091 5959 ' }, 'x@y.z', 'TH'), { phone: '085 091 5959' });
  for (const bad of [{ phone: '12' }, {}, { phone: '0850915959', email: 'a@b.co' }]) assert.equal(labelContact(bad, 'x@y.z', 'TH'), null, JSON.stringify(bad));
  assert.match(readFileSync('src/components/Navbar.svelte', 'utf8'), /\{#if shippingCountry!=='TH'\}<label[^\n]*id="label-email"/);
});
test('checkout sends the contact, and a corrected number starts a new payment', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  let sent: any;
  const fetcher = (async (_u: string, init: RequestInit) => { sent = JSON.parse(String(init.body)); return Response.json({ orderId: id, url: 'https://checkout.stripe.com/x' }); }) as unknown as typeof fetch;
  const contact = { phone: '0850915959', email: 'a@b.co' };
  await runCheckout({ submit: async () => ({ requestKey: id, locale: 'th', items: [] }), bind: () => {} }, 'th', { country: 'TH', method: 'ems_local', contact }, fetcher);
  assert.deepEqual(sent.contact, contact);
  const cart = addCartItem(emptyCart(), { productId: 'saxophone-end-plug', variant: 'plain', quantity: 1 });
  const first = await submitCart(cart, 'th', undefined, { country: 'TH', method: 'ems_local', contact });
  const same = await submitCart(first.state, 'th', undefined, { country: 'TH', method: 'ems_local', contact });
  const fixed = await submitCart(first.state, 'th', undefined, { country: 'TH', method: 'ems_local', contact: { ...contact, phone: '0811111111' } });
  assert.equal(first.request.requestKey, same.request.requestKey);
  assert.notEqual(first.request.requestKey, fixed.request.requestKey);
});
test('the admin order card and the printed label show both', () => {
  assert.match(readFileSync('src/components/account/AdminPanel.svelte', 'utf8'), /recipient\?\.phone/);
  const label = readFileSync('src/lib/server/admin.ts', 'utf8');
  assert.match(label, /recipient\.phone/);
  assert.match(label, /country!=='TH'&&\(record\.recipient\.email/, 'no email on a Thai label');
});
