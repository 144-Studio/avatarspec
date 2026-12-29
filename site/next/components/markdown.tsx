import type { ComponentProps, ReactNode } from 'react';
import defaults from 'fumadocs-ui/mdx';
import { Heading } from './heading';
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
  if (node.type === components.thead) return firstCells((node.props as { children?: ReactNode }).children);
  return [];
};
const firstCells = (node: ReactNode): ReactNode[] => {
  if (Array.isArray(node)) return node.flatMap(firstCells);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  return node.type === components.th ? [node] : firstCells((node.props as { children?: ReactNode }).children);
};

/** A wide table scrolls, from the keyboard too, and is announced by its column names. */
function Table(props: ComponentProps<'table'>) {
  const columns = firstRow(props.children).map(textOf).filter(Boolean).join(', ');
  return (
    <div className="table-wrap" role="group" aria-label={`Table: ${columns}`} tabIndex={0}>
      <table role="table" {...props} />
    </div>
  );
}

const heading = (as: ComponentProps<typeof Heading>['as']) => (props: ComponentProps<'h2'>) => <Heading as={as} label={textOf(props.children)} {...props} />;

function Paragraph(props: ComponentProps<'p'>) {
  return props.children === '{{live}}' ? <LiveAvatars /> : <p {...props} />;
}

export const components = {
  ...defaults,
  a: SiteLink,
  h1: heading('h1'),
  h2: heading('h2'),
  h3: heading('h3'),
  h4: heading('h4'),
  h5: heading('h5'),
  h6: heading('h6'),
  img: (props: ComponentProps<'img'>) => <img alt="" {...props} />,
  p: Paragraph,
  table: Table,
  // A stacked table (STACKED_TABLES in site/config.mjs) is not laid out as one, so its parts say what they are.
  thead: (props: ComponentProps<'thead'>) => <thead role="rowgroup" {...props} />,
  tbody: (props: ComponentProps<'tbody'>) => <tbody role="rowgroup" {...props} />,
  tr: (props: ComponentProps<'tr'>) => <tr role="row" {...props} />,
  th: (props: ComponentProps<'th'>) => <th role="columnheader" {...props} />,
  td: (props: ComponentProps<'td'>) => <td role="cell" {...props} />,
};
