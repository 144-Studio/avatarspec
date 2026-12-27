'use client';
import { useCopyButton } from 'fumadocs-ui/utils/use-copy-button';
import type { ComponentProps } from 'react';

type Props = ComponentProps<'h2'> & { as: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'; label: string };

const LINK = 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L12 5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12 19';
const TICK = 'm5 12.5 4.5 4.5L19 7.5';

/** A heading that links to itself. Its copy button sits beside it, not in it, so a screen reader reads only the heading's words. */
export function Heading({ as: As, label, id, children, ...rest }: Props) {
  const [copied, copy] = useCopyButton(() => {
    const url = new URL(window.location.href);
    url.hash = id ?? '';
    return navigator.clipboard.writeText(url.href);
  });
  if (!id) return <As {...rest}>{children}</As>;
  return (
    <div className={`heading heading-${As}`}>
      <As id={id} {...rest}><a data-card="" href={`#${id}`}>{children}</a></As>
      <button type="button" className="heading-copy" aria-live="polite" onClick={copy}>
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={copied ? TICK : LINK} /></svg>
        <span className="sr-only">{copied ? 'Link copied' : `Copy link to ${label}`}</span>
      </button>
    </div>
  );
}
