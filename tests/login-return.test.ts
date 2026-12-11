import test from 'node:test';
import assert from 'node:assert/strict';
import { safeCallback, switchLocale } from '../src/utils/navigation.ts';

test('Checkout close return preserves only a valid order reference through sign-in and language changes', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  assert.equal(safeCallback('/th/cancel?order_id=' + id + '&paid=true', 'ja'), '/ja/cancel?order_id=' + id);
  assert.equal(switchLocale('/ja/cart-cancelled?order_id=' + id, 'en'), '/cart-cancelled?order_id=' + id);
  assert.equal(safeCallback('/cancel?order_id=not-an-order', 'th'), '/th/cancel');
});
test('sign-in returns to the booking flow in the active locale', () => {
  assert.equal(safeCallback('/booking', 'en'), '/booking');
  assert.equal(safeCallback('/ja/booking', 'th'), '/th/booking');
  assert.equal(safeCallback('/profile/orders','th'),'/th/profile/orders');
  assert.equal(safeCallback('/th/profile/bookings','ja'),'/ja/profile/bookings');
});
test('sign-in never follows external, encoded or unsupported redirect destinations', () => {
  for (const value of ['https://evil.example', '//evil.example', '/\\evil.example', '/%2f%2fevil.example', '/api/auth/signout', '/booking?returnTo=https://evil.example', null]) {
    const path = safeCallback(value, 'en');
    assert.ok(path === '/profile' || path === '/booking');
    assert.ok(!path.includes('evil'));
  }
});

test('admin login returns to an allowlisted workspace page in an available locale', () => {
  assert.equal(safeCallback('/admin/repair-guide', 'en'), '/admin/repair-guide');
  assert.equal(safeCallback('/th/admin/shipping?extra=test', 'th'), '/th/admin/shipping');
  assert.equal(safeCallback('/th/admin/products', 'ja'), '/admin/products');
  assert.equal(safeCallback('/admin/unlisted', 'en'), '/profile');
});
