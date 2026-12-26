'use client';
import { Header } from 'fumadocs-ui/layouts/docs/slots/header';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

type Props = { html: string; navOf: Record<string, string | null> };

/**
 * The site's own header, the same markup as every other page (site/shell.mjs). Its HTML is set once and only the
 * current link changes after that, because the theme script has set up the button inside it.
 */
export function SiteHeader({ html, navOf }: Props) {
  const path = usePathname();
  const current = navOf[path.endsWith('/') ? path : `${path}/`];
  const ref = useRef<HTMLDivElement>(null);
  const [first] = useState(() => (current ? html.replace(`<li><a href="${current}"`, `$& aria-current="page"`) : html));
  useEffect(() => {
    for (const link of ref.current?.querySelectorAll('.site-nav a') ?? []) {
      if (link.getAttribute('href') === current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }, [current]);
  return <div ref={ref} className="contents" dangerouslySetInnerHTML={{ __html: first }} />;
}

/** Fumadocs puts a site title in its sidebar and phone bar. The header above already has one. */
export const NoTitle = () => null;

/** Fumadocs' phone bar, without calling itself the page's header: that is the one above. */
export const PhoneBar = () => <Header role="none" />;
