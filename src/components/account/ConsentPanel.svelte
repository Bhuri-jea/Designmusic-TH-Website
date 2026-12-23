<script lang="ts">
 import BrandLoader from '../ui/BrandLoader.svelte';
  import { onMount } from 'svelte';
  import { consentCopy } from '../../i18n/consent';
  import { TERMS_VERSION, type ConsentLocale } from '../../lib/consent';
  import { safeCallback } from '../../utils/navigation';
  let { lang = 'en' } = $props<{ lang?: ConsentLocale }>();
  let copy = $derived(consentCopy[lang as ConsentLocale] ?? consentCopy.en);
  let terms = $state(false), marketing = $state(false), busy = $state(false), ready = $state(false), status = $state('');
  let returnPath = '/profile';
  const prefix = () => (lang === 'en' ? '' : '/' + lang);

  onMount(async () => {
    returnPath = safeCallback(new URLSearchParams(window.location.search).get('returnTo'), lang);
    try {
      const response = await fetch('/api/profile', { cache: 'no-store' });
      if (response.status === 401) { window.location.replace(prefix() + '/login?returnTo=' + encodeURIComponent(returnPath)); return; }
      if (!response.ok) throw Error();
      // Already accepted the current terms: nothing to ask, carry on to where they were going.
      if ((await response.json()).customer?.consent?.termsAccepted) { window.location.replace(returnPath); return; }
      ready = true;
    } catch { status = copy.error; ready = true; }
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!terms) { status = copy.termsRequired; return; }
    busy = true; status = copy.saving;
    try {
      const response = await fetch('/api/consent', { method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ acceptTerms: true, marketing, termsVersion: TERMS_VERSION, locale: lang }) });
      if (response.ok) { window.location.replace(returnPath); return; }
      status = response.status === 409 ? copy.stale : copy.error;
    } catch { status = copy.error; }
    busy = false;
  }
</script>

<div class="w-full bg-neutral-900/60 backdrop-blur-xl border border-white/10 rounded-3xl overflow-hidden shadow-2xl p-10 md:p-14 text-left">
  <h1 class="font-serif text-4xl mb-4 text-center">{copy.title}</h1>
  {#if !ready}
    <BrandLoader label={copy.loading} />
  {:else}
    <p class="text-neutral-400 font-light mb-8 text-center">{copy.intro}</p>
    <form class="space-y-6" onsubmit={submit}>
      <label class="flex items-start gap-3 rounded-xl border border-white/15 p-4">
        <input class="mt-1 h-5 w-5 shrink-0" type="checkbox" name="terms" bind:checked={terms} required />
        <span><span class="text-xs uppercase tracking-[0.2em] text-[#c2aa6a]">{copy.required}</span><br />
          {copy.agreePre} <a class="underline" href="/policies#terms" target="_blank" rel="noopener">{copy.termsLink}</a> {copy.agreeMid} <a class="underline" href="/privacy" target="_blank" rel="noopener">{copy.privacyLink}</a>{copy.agreePost}</span>
      </label>
      <label class="flex items-start gap-3 rounded-xl border border-white/15 p-4">
        <input class="mt-1 h-5 w-5 shrink-0" type="checkbox" name="marketing" bind:checked={marketing} />
        <span><span class="text-xs uppercase tracking-[0.2em] text-neutral-400">{copy.optional}</span><br />
          {copy.marketingLabel}<br /><span class="text-sm text-neutral-400">{copy.marketingHelp}</span></span>
      </label>
      <button type="submit" disabled={busy} class="w-full bg-[#c2aa6a] text-[#171a1b] rounded-xl py-4 font-medium hover:bg-[#d0bc83] transition-colors disabled:opacity-50">{copy.continue}</button>
    </form>
  {/if}
  <p class="mt-4 min-h-5 text-sm text-neutral-300 text-center" role="status" aria-live="polite">{status}</p>
</div>
