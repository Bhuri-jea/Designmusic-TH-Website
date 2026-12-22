<script lang="ts">
  import { onMount } from 'svelte';
  import { consentCopy } from '../../i18n/consent';
  import { isUnsubscribeToken, type ConsentLocale } from '../../lib/consent';
  let { lang = 'en' } = $props<{ lang?: ConsentLocale }>();
  let copy = $derived(consentCopy[lang as ConsentLocale] ?? consentCopy.en);
  let token = $state(''), state = $state<'ask' | 'busy' | 'done' | 'invalid'>('ask'), failed = $state(false);
  const home = () => (lang === 'en' ? '/' : '/' + lang);
  onMount(() => {
    const value = new URLSearchParams(window.location.search).get('token');
    if (isUnsubscribeToken(value)) token = value; else state = 'invalid';
  });
  // The button, not the page load, unsubscribes: mail scanners that open links must not unsubscribe people.
  async function unsubscribe() {
    state = 'busy'; failed = false;
    try {
      const response = await fetch('/api/unsubscribe?token=' + encodeURIComponent(token), { method: 'POST' });
      if (!response.ok) throw Error();
      state = 'done';
    } catch { failed = true; state = 'ask'; }
  }
</script>

<div class="w-full bg-neutral-900/60 backdrop-blur-xl border border-white/10 rounded-3xl p-10 md:p-14 text-center">
  <h1 class="font-serif text-4xl mb-4">{copy.unsubTitle}</h1>
  {#if state === 'invalid'}
    <p class="text-neutral-300" role="alert">{copy.unsubInvalid}</p>
  {:else if state === 'done'}
    <p class="text-neutral-200" role="status">{copy.unsubDone}</p>
  {:else}
    <p class="text-neutral-400 font-light mb-8">{copy.unsubIntro}</p>
    <button type="button" disabled={state === 'busy'} onclick={unsubscribe} class="w-full bg-[#c2aa6a] text-[#171a1b] rounded-xl py-4 font-medium hover:bg-[#d0bc83] transition-colors disabled:opacity-50">{state === 'busy' ? copy.unsubBusy : copy.unsubButton}</button>
    {#if failed}<p class="mt-4 text-sm text-neutral-300" role="alert">{copy.error}</p>{/if}
  {/if}
  <p class="mt-8"><a class="underline text-neutral-300" href={home()}>{copy.home}</a></p>
</div>
