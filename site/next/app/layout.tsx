import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { DocsLayout } from 'fumadocs-ui/layouts/docs';
import { Provider } from '@/components/provider';
import { NoTitle, PhoneBar, SiteHeader } from '@/components/site-header';
import { inAppPaths, navOf, pageTree, shell } from '@/lib/pages';
import { SITE } from '../../config.mjs';
import './global.css';

export const metadata: Metadata = { metadataBase: new URL(SITE.origin), referrer: 'no-referrer' };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    // The theme script sets data-theme before React starts.
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        {['anybody-headline', 'atkinson-text'].map((face) => (
          <link key={face} rel="preload" href={`/type/${face}.woff2`} as="font" type="font/woff2" crossOrigin="" />
        ))}
        <link rel="stylesheet" href="/brand/tokens.css" />
        <link rel="stylesheet" href="/type/type.css" />
        <script src="/assets/theme.js" />
      </head>
      <body>
        <a className="skip" href="#content">Skip to content</a>
        <Provider paths={inAppPaths}>
          <SiteHeader html={shell.header(null)} navOf={navOf} />
          <DocsLayout tree={pageTree()} slots={{ navTitle: NoTitle, header: PhoneBar }} sidebar={{ collapsible: false }} themeSwitch={{ enabled: false }}>{children}</DocsLayout>
        </Provider>
        <div dangerouslySetInnerHTML={{ __html: shell.footer }} />
      </body>
    </html>
  );
}
