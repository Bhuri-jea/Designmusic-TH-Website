// Shows the Design Music loader while the browser waits for the next page.
export const PAGE_LOADING_EVENT = 'dm:page-loading';
export const SHOW_DELAY_MS = 250;
export const GIVE_UP_MS = 20_000;

type Click = Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'defaultPrevented'>;
type Link = { href: string; target: string; download: boolean };

export function leavesPage(click: Click, link: Link, here: string): boolean {
  if (click.defaultPrevented || click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return false;
  if (link.download || (link.target && link.target !== '_self')) return false;
  let next: URL;
  try { next = new URL(link.href); } catch { return false; }
  const current = new URL(here);
  // API links are downloads (for example the CSV report): the page stays where it is.
  if (next.origin !== current.origin || next.pathname.startsWith('/api/')) return false;
  return !(next.hash && next.pathname === current.pathname && next.search === current.search);
}

// For code that moves to another page itself (for example to the Stripe checkout).
export function announcePageLoading() {
  window.dispatchEvent(new Event(PAGE_LOADING_EVENT));
}

export function startPageLoader(box: HTMLElement, win: Window = window) {
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let giveUpTimer: ReturnType<typeof setTimeout> | undefined;
  // "Stay on this page" in the unsaved-changes dialog: the page is not leaving after all.
  const onBeforeUnload = (event: Event) => { setTimeout(() => { if (event.defaultPrevented) hide(); }, 0); };
  function hide() {
    clearTimeout(showTimer);
    clearTimeout(giveUpTimer);
    win.removeEventListener('beforeunload', onBeforeUnload);
    if (!box.hidden) box.hidePopover?.();
    box.hidden = true;
  }
  function show() {
    hide();
    win.addEventListener('beforeunload', onBeforeUnload);
    showTimer = setTimeout(() => {
      box.hidden = false;
      // As a popover it also covers open dialogs such as the cart.
      box.showPopover?.();
      giveUpTimer = setTimeout(hide, GIVE_UP_MS);
    }, SHOW_DELAY_MS);
  }
  win.addEventListener(PAGE_LOADING_EVENT, show);
  win.addEventListener('pageshow', hide);
  win.addEventListener('click', event => {
    const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (anchor && leavesPage(event, { href: anchor.href, target: anchor.target, download: anchor.hasAttribute('download') }, win.location.href)) show();
  });
}
