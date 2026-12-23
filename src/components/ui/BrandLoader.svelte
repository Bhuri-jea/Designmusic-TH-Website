<script lang="ts">
  // The one loading mark for the whole site. `inline` is the small ring for buttons and status lines.
  let { label, size = 'md' } = $props<{ label: string; size?: 'inline' | 'md' | 'lg' }>();
</script>

{#if size === 'inline'}
  <span class="dm-inline"><span class="dm-mark" aria-hidden="true"><span class="dm-orbit"></span></span>{label}</span>
{:else}
  <div class="dm-loader" class:dm-large={size === 'lg'} role="status">
    <span class="dm-mark" aria-hidden="true">
      <span class="dm-orbit"></span>
      <span class="dm-word"><span>Design</span><span>Music</span></span>
    </span>
    <span class="dm-label">{label}</span>
  </div>
{/if}

<style>
  .dm-loader { --dm-size: 112px; --dm-line: 2px; display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 28px 16px; text-align: center; color: inherit; animation: dm-appear 200ms ease-out; }
  .dm-large { --dm-size: 148px; }
  .dm-inline { --dm-size: 1.25em; --dm-line: 2px; display: inline-flex; align-items: center; gap: .55em; }
  .dm-mark { position: relative; display: grid; place-items: center; flex: none; width: var(--dm-size); height: var(--dm-size); }
  .dm-mark::before { content: ''; position: absolute; inset: 0; border: 1px solid currentColor; border-radius: 50%; opacity: .2; }
  .dm-orbit { position: absolute; inset: 0; border: var(--dm-line) solid transparent; border-top-color: var(--dm-loader-accent, #c2aa6a); border-radius: 50%; animation: dm-turn 1.5s linear infinite; }
  /* Inside buttons the ring takes the text colour: gold would vanish on the gold button. */
  .dm-inline .dm-orbit { border-top-color: currentColor; }
  /* The bead leads the arc: it sits on the ring at the arc's front end (45 degrees). */
  .dm-loader .dm-orbit::after { content: ''; position: absolute; left: 85.36%; top: 14.64%; width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px; border-radius: 50%; background: var(--dm-loader-accent, #c2aa6a); }
  .dm-word { display: grid; justify-items: center; font-family: var(--font-serif, Georgia, serif); font-size: calc(var(--dm-size) * .175); line-height: 1.15; letter-spacing: .02em; }
  .dm-label { font-size: .95rem; opacity: .8; }
  @keyframes dm-turn { to { transform: rotate(360deg); } }
  @keyframes dm-appear { from { opacity: 0; } }
  @keyframes dm-breathe { 50% { opacity: .35; } }
  /* No spinning for people who ask for less motion: the ring fades gently instead (beats the site-wide "no animation" rule). */
  @media (prefers-reduced-motion: reduce) {
    .dm-mark .dm-orbit { animation: dm-breathe 2.4s ease-in-out infinite !important; }
  }
</style>
