import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { accountCopy } from '../src/i18n/account.ts';
import { ui } from '../src/i18n/ui.ts';

const root = new URL('..', import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

test('one shared Turnstile widget serves the booking form and the signup form', () => {
  assert.match(read('src/components/ui/TurnstileWidget.svelte'), /challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/);
  const booking = read('src/components/ui/BookingForm.svelte');
  const login = read('src/components/account/LoginPanel.svelte');
  for (const source of [booking, login]) assert.match(source, /<TurnstileWidget/);
  assert.doesNotMatch(booking, /challenges\.cloudflare\.com/, 'booking no longer loads the script itself');
  assert.match(login, /captchaToken/);
  assert.match(login, /\{#if needsCaptcha && turnstileSiteKey\}/);
  assert.match(login, /needsCaptcha = \$derived\(mode === 'signup' \|\| linkOnly\)/, 'every form that sends an email is protected');
});
test('captcha messages exist for signup and booking in all four languages', () => {
  for (const lang of ['en', 'th', 'ja', 'zh-CN'] as const) {
    const copy = accountCopy[lang] as Record<string, string>;
    assert.ok(copy.captchaRequired && copy.captchaFailed, `accountCopy ${lang}`);
    assert.ok(ui[lang]['booking.captchaRequired' as keyof typeof ui.en] && ui[lang]['booking.captchaFailed' as keyof typeof ui.en], `ui ${lang}`);
  }
});
