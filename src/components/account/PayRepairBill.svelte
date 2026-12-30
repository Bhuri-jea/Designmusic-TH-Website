<script lang="ts">
  import { onMount } from 'svelte';
  import BrandLoader from '../ui/BrandLoader.svelte';
  import { billCopy } from '../../i18n/repair-bill';
  import { discountCopy, discountText } from '../../i18n/discount';
  import { normalizeCode } from '../../lib/discount';
  import { announcePageLoading } from '../../lib/page-loader';
  import { billMoney, type PublicBill } from '../../lib/repair-bill';
  import { localizedPath } from '../../utils/navigation';
  import type { Locale } from '../../lib/catalog';
  let { lang = 'en', token, signedIn = false } = $props<{ lang?: Locale; token: string; signedIn?: boolean }>();
  // Discount codes are for members; paying the bill itself never needs an account.
  let signedOut = $state(false);
  const member = $derived(signedIn && !signedOut);
  const loginHref = $derived(localizedPath('/login', lang) + '?returnTo=' + encodeURIComponent(localizedPath('/pay/' + token, lang)));
  const t = (key: keyof typeof billCopy.en, values: Record<string, string> = {}) => billCopy[lang as Locale][key].replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
  const code = (key: keyof typeof discountCopy.en, values = {}) => discountText(lang, key, values);
  let bill = $state<PublicBill | null>(null), error = $state(''), message = $state('');
  let typed = $state(''), applied = $state<{ code: string; percent: number; amountOff: number; total: number; maxOff: number | null } | null>(null), codeError = $state('');
  let checking = $state(false), paying = $state(false), confirming = $state(false);
  const money = (amount: number) => billMoney(amount, bill!.currency, lang);
  const day = (iso: string) => new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'Asia/Bangkok' }).format(new Date(iso));
  const total = $derived(applied ? applied.total : bill?.total ?? 0);
  const payable = $derived(bill?.status === 'open' && !bill.pastDue && !confirming);

  async function load() {
    error = '';
    try {
      const response = await fetch('/api/pay?token=' + encodeURIComponent(token), { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      bill = data;
    } catch (cause) { if (!bill) error = (cause as Error).message === 'bill_not_found' ? 'bill_not_found' : 'failed'; }
  }
  onMount(() => {
    let stop = false;
    (async () => {
      confirming = new URLSearchParams(window.location.search).has('done');
      await load();
      // Back from Stripe: the confirmation can arrive a few seconds later.
      for (let i = 0; confirming && !stop && bill?.status === 'open' && i < 15; i++) { await new Promise(resolve => setTimeout(resolve, 3000)); if (!stop) await load(); }
      if (bill && bill.status !== 'open') confirming = false;
      else if (confirming && !stop) { confirming = false; message = t('bill_processing'); }
    })();
    const back = (event: PageTransitionEvent) => { if (event.persisted) { paying = false; void load(); } };
    window.addEventListener('pageshow', back);
    return () => { stop = true; window.removeEventListener('pageshow', back); };
  });
  async function post(body: Record<string, unknown>) {
    const response = await fetch('/api/pay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, ...body }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error ?? 'failed');
    return data;
  }
  async function apply(event: SubmitEvent) {
    event.preventDefault();
    if (checking) return;
    const value = normalizeCode(typed);
    codeError = '';
    if (!value) { codeError = code('discount_not_found'); return; }
    checking = true;
    try { applied = await post({ action: 'check', code: value }); typed = ''; }
    catch (cause) { if ((cause as Error).message === 'unauthenticated') signedOut = true; else codeError = explain((cause as Error).message); }
    checking = false;
  }
  const explain = (key: string) => key in discountCopy.en ? code(key as 'failed') : key in billCopy.en ? t(key as 'failed') : t('failed');
  async function pay() {
    if (paying) return;
    paying = true; message = '';
    try {
      const data = await post({ action: 'pay', ...(applied ? { code: applied.code } : {}) });
      if (data.url) { announcePageLoading(); window.location.assign(data.url); return; }
      await load();
    } catch (cause) {
      const key = (cause as Error).message;
      if (key === 'unauthenticated') { signedOut = true; message = code('signIn'); } else message = explain(key);
      // While another payment is being confirmed the code stays, so trying again never charges the full price by surprise.
      if ((key.startsWith('discount_') && key !== 'discount_in_use') || key === 'unauthenticated') applied = null;
      await load();
    }
    paying = false;
  }
</script>

<article class="bill">
  <header><div><p class="brand">Design Music</p><h1>{t('title')}</h1></div>{#if bill}<p class="number">{bill.number}</p>{/if}</header>
  {#if error}<p role="alert">{explain(error)}</p>{#if error === 'failed'}<button class="btn" onclick={load}>{t('retry')}</button>{/if}
  {:else if !bill}<BrandLoader label={t('loading')} />
  {:else}
    <p class="muted">{t('forName')} <strong>{bill.customerName}</strong></p>
    <table><tbody>
      {#each bill.items as item}<tr><td>{item.description}{#if item.quantity > 1}<small>{item.quantity} × {money(item.unitAmount)}</small>{/if}</td><td>{money(item.unitAmount * item.quantity)}</td></tr>{/each}
      {#if bill.discount}<tr class="off"><td>{bill.discount.code} (−{bill.discount.percent}%)</td><td>−{money(bill.discount.amount)}</td></tr>
      {:else if applied}<tr class="off"><td>{applied.code} (−{applied.percent}%{applied.maxOff !== null ? ', ' + code('upTo', { max: money(applied.maxOff) }) : ''}) {#if payable}<button type="button" class="link" onclick={() => (applied = null)}>{code('remove')}</button>{/if}</td><td>−{money(applied.amountOff)}</td></tr>{/if}
    </tbody><tfoot><tr><th scope="row">{t('total')}</th><td>{money(total)}</td></tr></tfoot></table>
    {#if bill.note}<p class="note">{bill.note}</p>{/if}

    {#if bill.status === 'paid'}
      <div class="state good" role="status"><strong>{t('paid')}</strong><span>{t('paidOn', { date: day(bill.paidAt!) })}</span>{#if bill.refundedAmount > 0}<span>{t('refunded', { amount: money(bill.refundedAmount) })}</span>{/if}</div>
      <button class="btn no-print" onclick={() => window.print()}>{t('print')}</button>
    {:else if bill.status === 'canceled'}<p class="state" role="status">{t('canceled')}</p>
    {:else if confirming}<BrandLoader label={t('confirming')} />
    {:else if bill.pastDue}<p class="state" role="status">{t('pastDue')}</p>
    {:else}
      {#if bill.dueAt}<p class="muted">{t('due', { date: day(bill.dueAt) })}</p>{/if}
      {#if bill.allowCode && !applied && !member}<p class="muted no-print">{code('guest')} <a class="link" href={loginHref}>{code('login')}</a></p>
      {:else if bill.allowCode && !applied}<form class="code no-print" onsubmit={apply}><label>{code('label')}<input autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" bind:value={typed} disabled={paying} /></label><button class="btn" disabled={checking || paying || !typed.trim()}>{#if checking}<BrandLoader size="inline" label={code('checking')} />{:else}{code('apply')}{/if}</button></form>{/if}
      {#if codeError}<p class="warn" role="alert">{codeError}</p>{/if}
      <button class="pay no-print" onclick={pay} disabled={paying || checking}>{#if paying}<BrandLoader size="inline" label={t('starting')} />{:else}{t('pay', { amount: money(total) })}{/if}</button>
      <p class="muted small">{t(bill.currency === 'thb' ? 'cardThb' : 'card')} {t('secure')}</p>
    {/if}
    {#if message && bill.status === 'open'}<p class="warn" role="alert">{message}</p>{/if}
  {/if}
  <p class="muted small">{t('contact')}</p>
</article>

<style>
  .bill { --dm-loader-accent: #8f7030; display: grid; gap: 18px; width: 100%; max-width: 620px; margin: 0 auto; padding: clamp(22px, 5vw, 44px); border-radius: 18px; background: #fffdf8; color: #2b252a; box-shadow: 0 18px 50px #0005; }
  header { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; padding-bottom: 16px; border-bottom: 2px solid #c2aa6a; }
  .brand { margin: 0; font-family: var(--font-serif, Georgia, serif); color: #7a5f28; }
  h1 { margin: 0; font-family: var(--font-serif, Georgia, serif); font-size: clamp(26px, 6vw, 36px); line-height: 1.25; color: inherit; }
  .number { margin: 0; white-space: nowrap; font-weight: 700; }
  .muted { margin: 0; color: #635b60; } .small { font-size: 14px; } .muted strong { color: #2b252a; }
  table { width: 100%; border-collapse: collapse; }
  td, th { padding: 12px 0; border-bottom: 1px solid #e6dfd0; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
  td:last-child { padding-left: 16px; text-align: right; white-space: nowrap; }
  td small { display: block; color: #635b60; }
  tfoot :is(td, th) { border: 0; padding-top: 16px; font-size: 22px; font-weight: 700; }
  .off { color: #1f6f5c; }
  .link { min-height: 32px; text-decoration: underline; color: #635b60; }
  .note { margin: 0; white-space: pre-line; overflow-wrap: anywhere; }
  .state { display: grid; gap: 4px; margin: 0; padding: 16px; border-radius: 12px; background: #f3ecdd; } .good { background: #dff0e6; color: #17513f; } .good strong { font-size: 20px; }
  .code { display: flex; align-items: flex-end; gap: 10px; } .code label { flex: 1; min-width: 0; font-size: 14px; }
  .code input { display: block; width: 100%; min-height: 46px; margin-top: 4px; padding: 8px 12px; border: 1px solid #9b9185; border-radius: 9px; background: #fff; color: #2b252a; text-transform: uppercase; }
  .bill .btn { min-height: 46px; padding: 0 18px; border: 1px solid #9b9185; border-radius: 9px; background: #fff; color: #2b252a; }
  .pay { min-height: 56px; border-radius: 12px; background: #c2aa6a; color: #171a1b; font-size: 18px; font-weight: 700; } .pay:hover:not(:disabled) { background: #d0bc83; } :is(.pay, .bill .btn):disabled { opacity: .6; }
  .warn { margin: 0; color: #9b2424; }
  @media print { .no-print { display: none; } .bill { box-shadow: none; } }
</style>
