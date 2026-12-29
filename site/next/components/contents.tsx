'use client';
import { useItems, type TOCItemInfo } from 'fumadocs-core/toc';

/** The contents of a long page: its main sections, with only the one being read opened. */
export function Contents() {
  const items = useItems();
  const sections: { head: TOCItemInfo; inner: TOCItemInfo[] }[] = [];
  for (const item of items) {
    if (item.original.depth <= 2 || !sections.length) sections.push({ head: item, inner: [] });
    else sections.at(-1)?.inner.push(item);
  }
  const current = sections.find(({ head, inner }) => head.active || inner.some((i) => i.active));
  const link = ({ original, active }: TOCItemInfo) => <a href={original.url} data-active={active}>{original.title}</a>;
  return (
    <nav id="nd-toc" aria-labelledby="toc-title" className="contents-list sticky top-(--fd-docs-row-1) h-[calc(var(--fd-docs-height)-var(--fd-docs-row-1))] flex flex-col [grid-area:toc] w-(--fd-toc-width) pt-12 pe-4 pb-2 xl:layout:[--fd-toc-width:268px] max-xl:hidden">
      <h3 id="toc-title">On this page</h3>
      <ol>
        {sections.map((s) => (
          <li key={s.head.original.url} data-current={s === current}>
            {link(s.head)}
            {s === current && s.inner.length ? <ol>{s.inner.map((i) => <li key={i.original.url} data-depth={i.original.depth}>{link(i)}</li>)}</ol> : null}
          </li>
        ))}
      </ol>
    </nav>
  );
}
