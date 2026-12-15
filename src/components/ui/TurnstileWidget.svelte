<script lang="ts">
  import { turnstileSiteKey as siteKey } from '../../lib/turnstile-client';

  let { lang = 'en', token = $bindable('') } = $props<{ lang?: string; token?: string }>();
  const widgetLang: Record<string, string> = { en: 'en', ja: 'ja', 'zh-CN': 'zh-cn', th: 'th' };
  let box = $state<HTMLElement | null>(null);
  let widgetId: string | undefined;

  function loadScript(): Promise<any> {
    const w = window as any;
    if (w.turnstile) return Promise.resolve(w.turnstile);
    return new Promise((resolve, reject) => {
      let el = document.getElementById('turnstile-script') as HTMLScriptElement | null;
      if (!el) {
        el = document.createElement('script');
        el.id = 'turnstile-script';
        el.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        el.async = true;
        document.head.appendChild(el);
      }
      el.addEventListener('load', () => resolve(w.turnstile));
      el.addEventListener('error', reject);
    });
  }

  $effect(() => {
    if (!siteKey || !box) return;
    const target = box;
    let cancelled = false;
    loadScript().then((turnstile) => {
      if (cancelled || !turnstile) return;
      widgetId = turnstile.render(target, {
        sitekey: siteKey,
        theme: 'dark',
        language: widgetLang[lang] ?? 'en',
        callback: (value: string) => { token = value; },
        'expired-callback': () => { token = ''; },
        'error-callback': () => { token = ''; },
      });
    }).catch(() => { token = ''; });
    return () => {
      cancelled = true;
      const turnstile = (window as any).turnstile;
      if (turnstile && widgetId !== undefined) { try { turnstile.remove(widgetId); } catch { /* already gone */ } }
      widgetId = undefined;
      token = '';
    };
  });

  // A token works once, so the parent asks for a fresh one after every attempt.
  export function reset() {
    const turnstile = (window as any).turnstile;
    if (turnstile && widgetId !== undefined) { try { turnstile.reset(widgetId); } catch { /* ignore */ } }
    token = '';
  }
</script>

{#if siteKey}<div bind:this={box} class="min-h-[65px]"></div>{/if}
