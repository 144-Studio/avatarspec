import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { DocsLayout } from 'fumadocs-ui/layouts/docs';
import { Provider } from '@/components/provider';
import { pageTree, paths } from '@/lib/pages';
import { SITE } from '../../config.mjs';
import './global.css';

export const metadata: Metadata = { metadataBase: new URL(SITE.origin), referrer: 'no-referrer' };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <Provider paths={paths}>
          <DocsLayout tree={pageTree()} nav={{ title: SITE.name }} themeSwitch={{ enabled: false }}>{children}</DocsLayout>
        </Provider>
      </body>
    </html>
  );
}
