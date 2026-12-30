<script lang="ts">
  import BrandLoader from './BrandLoader.svelte';
  import { cart } from '../../store/cart.svelte';
  import { discount } from '../../store/discount.svelte';
  import { discountCopy, discountText } from '../../i18n/discount';
  import { normalizeCode } from '../../lib/discount';
  import { formatPrice, type Locale } from '../../lib/catalog';
  // Codes are for members: a guest is asked to sign in instead of typing a code that would be refused.
  let { lang = 'en', disabled = false, guest = false, loginHref, onlogin } = $props<{ lang?: Locale; disabled?: boolean; guest?: boolean; loginHref: string; onlogin?: () => void }>();
  const t = (key: keyof typeof discountCopy.en, values = {}) => discountText(lang, key, values);
  let typed = $state('');
  // Any change in the cart can change the saving, so ask the server again.
  $effect(() => {
    const items = cart.items.map(({ productId, variant, options, quantity }) => ({ productId, variant, options: options ? { ...options } : undefined, quantity }));
    discount.code;
    void discount.refresh(items, lang);
  });
  function apply(event: SubmitEvent) {
    event.preventDefault();
    const code = normalizeCode(typed);
    if (!code) { discount.set(''); discount.error = 'discount_not_found'; return; }
    typed = '';
    discount.set(code);
  }
</script>

<div class="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-neutral-200">
  {#if discount.code}
    <div class="flex items-center justify-between gap-3">
      {#if discount.checking}<span role="status"><BrandLoader size="inline" label={t('checking')} /></span>
      {:else if discount.result}<span role="status">{t('applied', discount.result)}{#if discount.result.maxOff !== null} ({t('upTo', { max: formatPrice(discount.result.maxOff, lang) })}){/if}<strong class="block text-[#d8ba78]">−{formatPrice(discount.result.amountOff, lang)}</strong></span>
      {:else}<strong>{discount.code}</strong>{/if}
      <button type="button" class="min-h-11 shrink-0 whitespace-nowrap px-2 underline" {disabled} onclick={() => discount.set('')}>{t('remove')}</button>
    </div>
  {:else if guest}
    <p>{t('guest')} <a class="underline" href={loginHref} onclick={onlogin}>{t('login')}</a></p>
  {:else}
    <form class="flex items-end gap-2" onsubmit={apply}>
      <label class="min-w-0 flex-1">{t('label')}<input class="input input-bordered mt-1 w-full bg-neutral-900 text-white uppercase" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" bind:value={typed} {disabled} /></label>
      <button class="btn btn-secondary min-h-11" disabled={disabled || !typed.trim()}>{t('apply')}</button>
    </form>
  {/if}
  {#if discount.error && !discount.checking}<p class="mt-2 text-amber-200" role="alert">{t(discount.error as 'failed')}{#if discount.error === 'signIn'} <a class="underline" href={loginHref} onclick={onlogin}>{t('login')}</a>{/if}</p>{/if}
</div>
