'use client';
import { useEffect, useRef, useState, type ComponentType, type ReactNode, type RefObject } from 'react';
import type { SharedProps } from 'fumadocs-ui/contexts/search';
import { RootProvider } from 'fumadocs-ui/provider/next';
import { PathsProvider, SiteLink } from './link';

type Dialog = ComponentType<SharedProps & { typed: RefObject<string | null> }>;

// Fumadocs mounts its search dialog on page load. Wait until it is wanted, so nobody downloads search without using it.
// Its code loads when the pointer or the focus reaches a search button, so it is ready by the click. It is kept in state,
// not in React's lazy(), which would hold the dialog back for 300 ms even when the code is already here.
function SearchDialog(props: SharedProps) {
  const [Dialog, setDialog] = useState<Dialog | null>(null);
  const [near, setNear] = useState(false);
  const typed = useRef<string | null>(''); // null once the box has the focus
  useEffect(() => {
    const reach = ({ target }: Event) => setNear(target instanceof Element && !!target.closest('[data-search], [data-search-full]'));
    for (const type of ['pointerover', 'focusin']) document.addEventListener(type, reach, { passive: true });
    return () => { for (const type of ['pointerover', 'focusin']) document.removeEventListener(type, reach); };
  }, []);
  const { open, onOpenChange } = props;
  useEffect(() => {
    // If this fails, search closes, so the page gets its keys back. Reaching for it or opening it again tries again.
    if ((near || open) && !Dialog) import('./search').then((m) => setDialog(() => m.default), () => onOpenChange(false));
  }, [near, open, Dialog]);
  useEffect(() => {
    // Keep what is typed between opening search and the box being ready for it. The box takes it over when it gets the focus.
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (typed.current === null || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.key === 'Escape') { typed.current = null; onOpenChange(false); return; }
      if (e.key.length === 1) typed.current += e.key;
      else if (e.key === 'Backspace') typed.current = typed.current.slice(0, -1);
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('keydown', key, true); typed.current = ''; };
  }, [open]);
  return open && Dialog ? <Dialog {...props} typed={typed} /> : null;
}

export function Provider({ paths, children }: { paths: string[]; children: ReactNode }) {
  return (
    <PathsProvider paths={paths}>
      <RootProvider components={{ Link: SiteLink }} theme={{ enabled: false }} search={{ SearchDialog }}>{children}</RootProvider>
    </PathsProvider>
  );
}
