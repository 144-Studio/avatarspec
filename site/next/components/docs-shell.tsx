'use client';
import type { Folder, Root } from 'fumadocs-core/page-tree';
import { DocsLayout } from 'fumadocs-ui/layouts/docs';
import { usePathname } from 'next/navigation';
import { type ReactNode, useMemo } from 'react';
import { NoTitle, PhoneBar } from './site-header';

/** A closed group opens when the page being read is inside it. */
const openFor = (group: Folder, path: string): Folder => ({
  ...group,
  defaultOpen: group.defaultOpen || group.children.some((n) => n.type === 'page' && n.url === path),
  children: group.children.map((n) => (n.type === 'folder' ? openFor(n, path) : n)),
});

/**
 * Fumadocs' layout with the site's menu. Fumadocs opens the current page's group itself, but it drops the slash at the
 * end of an address before it looks, and every address here keeps one, so it never finds the page.
 */
export function DocsShell({ tree, children }: { tree: Root; children: ReactNode }) {
  const at = usePathname();
  const path = at.endsWith('/') ? at : `${at}/`;
  const menu = useMemo(() => ({ ...tree, children: tree.children.map((n) => (n.type === 'folder' ? openFor(n, path) : n)) }), [tree, path]);
  return <DocsLayout tree={menu} slots={{ navTitle: NoTitle, header: PhoneBar }} sidebar={{ collapsible: false }} themeSwitch={{ enabled: false }}>{children}</DocsLayout>;
}
