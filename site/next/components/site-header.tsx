'use client';
import { SidebarTrigger } from 'fumadocs-ui/layouts/docs/slots/sidebar';
import { SearchTrigger } from 'fumadocs-ui/layouts/shared/slots/search-trigger';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

type Props = { html: string; navOf: Record<string, string | null> };

/**
 * The site's own header, the same markup as every other page (site/shell.mjs). Its HTML is set once and only the
 * current link changes after that, because the theme script has set up the button inside it.
 */
export function SiteHeader({ html, navOf }: Props) {
  const path = usePathname();
  const here = path.endsWith('/') ? path : `${path}/`;
  const current = navOf[here];
  const mark = here === current ? 'page' : 'true'; // the link's own page, or one in its section
  const ref = useRef<HTMLDivElement>(null);
  const [first] = useState(() => (current ? html.replace(`<li><a href="${current}"`, `$& aria-current="${mark}"`) : html));
  useEffect(() => {
    for (const link of ref.current?.querySelectorAll('.site-nav a') ?? []) {
      if (link.getAttribute('href') === current) link.setAttribute('aria-current', mark);
      else link.removeAttribute('aria-current');
    }
  }, [current, mark]);
  return <div ref={ref} className="contents" dangerouslySetInnerHTML={{ __html: first }} />;
}

/** Fumadocs puts a site title in its sidebar and phone bar. The header above already has one. */
export const NoTitle = () => null;

/** The phone's bar, in place of Fumadocs' own: search, and a menu button that says what it is. */
export const PhoneBar = () => (
  <div id="nd-subnav" className="[grid-area:header] sticky top-(--fd-docs-row-1) z-30 flex items-center justify-between h-(--fd-header-height) md:hidden max-md:layout:[--fd-header-height:--spacing(14)]">
    <SearchTrigger hideIfDisabled />
    <SidebarTrigger aria-label={undefined} className="flex items-center gap-2 rounded-lg px-2">
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><path d="M3 5.5h14M3 10h14M3 14.5h14" stroke="currentColor" strokeWidth="1.5" /></svg>
      Menu
    </SidebarTrigger>
  </div>
);
