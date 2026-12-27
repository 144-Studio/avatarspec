'use client';
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import type { SharedProps } from 'fumadocs-ui/contexts/search';
import { RootProvider } from 'fumadocs-ui/provider/next';
import { PathsProvider, SiteLink } from './link';

type Dialog = ComponentType<SharedProps>;

// Fumadocs mounts its search dialog on page load. Wait until it is wanted, so nobody downloads search without using it.
// Its code loads when the pointer or the focus reaches a search button, so it is ready by the click. It is kept in state,
// not in React's lazy(), which would hold the dialog back for 300 ms even when the code is already here.
function SearchDialog(props: SharedProps) {
  const [Dialog, setDialog] = useState<Dialog | null>(null);
  const [near, setNear] = useState(false);
  const wanted = near || props.open;
  useEffect(() => {
    const reach = ({ target }: Event) => setNear(target instanceof Element && !!target.closest('[data-search], [data-search-full]'));
    for (const type of ['pointerover', 'focusin']) document.addEventListener(type, reach, { passive: true });
    return () => { for (const type of ['pointerover', 'focusin']) document.removeEventListener(type, reach); };
  }, []);
  useEffect(() => {
    // If this fails, the next time search is wanted tries again.
    if (wanted && !Dialog) import('./search').then((m) => setDialog(() => m.default), () => {});
  }, [wanted, Dialog]);
  return props.open && Dialog ? <Dialog {...props} /> : null;
}

export function Provider({ paths, children }: { paths: string[]; children: ReactNode }) {
  return (
    <PathsProvider paths={paths}>
      <RootProvider components={{ Link: SiteLink }} theme={{ enabled: false }} search={{ SearchDialog }}>{children}</RootProvider>
    </PathsProvider>
  );
}
