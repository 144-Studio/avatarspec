'use client';
import { lazy, Suspense, type ReactNode } from 'react';
import type { SharedProps } from 'fumadocs-ui/contexts/search';
import { RootProvider } from 'fumadocs-ui/provider/next';
import { PathsProvider, SiteLink } from './link';

const Dialog = lazy(() => import('./search'));
// Fumadocs mounts its search dialog on page load. Wait until it is opened, so nobody downloads search without using it.
function SearchDialog(props: SharedProps) {
  return props.open ? <Suspense><Dialog {...props} /></Suspense> : null;
}

export function Provider({ paths, children }: { paths: string[]; children: ReactNode }) {
  return (
    <PathsProvider paths={paths}>
      <RootProvider components={{ Link: SiteLink }} theme={{ enabled: false }} search={{ SearchDialog }}>{children}</RootProvider>
    </PathsProvider>
  );
}
