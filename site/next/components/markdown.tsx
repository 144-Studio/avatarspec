import type { ComponentProps, ReactNode } from 'react';
import defaults from 'fumadocs-ui/mdx';
import { LiveAvatars } from './live-avatars';
import { SiteLink } from './link';

const textOf = (node: ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return node && typeof node === 'object' && 'props' in node ? textOf((node.props as { children?: ReactNode }).children) : '';
};
const firstRow = (node: ReactNode): ReactNode[] => {
  if (Array.isArray(node)) return node.flatMap(firstRow);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  if (node.type === 'thead') return firstCells((node.props as { children?: ReactNode }).children);
  return [];
};
const firstCells = (node: ReactNode): ReactNode[] => {
  if (Array.isArray(node)) return node.flatMap(firstCells);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  return node.type === 'th' ? [node] : firstCells((node.props as { children?: ReactNode }).children);
};

/** A wide table scrolls, from the keyboard too, and is announced by its column names. */
function Table(props: ComponentProps<'table'>) {
  const columns = firstRow(props.children).map(textOf).filter(Boolean).join(', ');
  return (
    <div className="relative overflow-auto prose-no-margin my-6" role="group" aria-label={`Table: ${columns}`} tabIndex={0}>
      <table {...props} />
    </div>
  );
}

function Paragraph(props: ComponentProps<'p'>) {
  return props.children === '{{live}}' ? <LiveAvatars /> : <p {...props} />;
}

export const components = {
  ...defaults,
  a: SiteLink,
  img: (props: ComponentProps<'img'>) => <img alt="" {...props} />,
  p: Paragraph,
  table: Table,
};
