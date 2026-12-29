import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DocsBody, DocsPage } from 'fumadocs-ui/layouts/docs/page';
import { TOCPopover, TOCProvider } from 'fumadocs-ui/layouts/docs/page/slots/toc';
import { Contents } from '@/components/contents';
import { FileTable, NextPage, Source } from '@/components/own-pages';
import { loadPage, paths } from '@/lib/pages';
import { SITE } from '../../../config.mjs';
import './pages.css';

type Props = { params: Promise<{ slug: string[] }> };
const pathOf = async (params: Props['params']) => {
  const path = `/${(await params).slug.join('/')}`;
  return paths.includes(path) ? path : `${path}/`;
};

export const dynamicParams = false;
export const generateStaticParams = () => paths.map((p) => ({ slug: p.split('/').filter(Boolean) }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const path = await pathOf(params);
  const title = `${(await loadPage(path))?.title} · ${SITE.name}`;
  return {
    title,
    description: SITE.description,
    alternates: { canonical: path },
    icons: {
      icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/brand/icon-192.png', type: 'image/png', sizes: '192x192' }],
      apple: '/brand/apple-touch-icon.png',
    },
    openGraph: {
      type: 'website', siteName: SITE.name, title, description: SITE.description, url: path,
      images: [{ url: '/brand/social-card.png', width: 1200, height: 630, alt: 'Avatar Spec: avatars that show what an agent is doing. Six sample avatars, each labeled with its state.' }],
    },
    twitter: { card: 'summary_large_image' },
  };
}

export default async function Page({ params }: Props) {
  const page = await loadPage(await pathOf(params));
  if (!page) notFound();
  const long = page.path === '/spec/'; // its contents would be longer than the screen
  const files = page.files && { id: 'files', title: 'Files' };
  return (
    <DocsPage breadcrumb={{ enabled: false }} footer={{ enabled: false }} slots={long ? { toc: { provider: TOCProvider, main: Contents, popover: TOCPopover } } : undefined} toc={[...page.toc, ...(files ? [{ title: files.title, url: `#${files.id}`, depth: 2 }] : [])]}>
      <DocsBody id="content" className={page.stacked ? 'stacked' : undefined}>
        <h1>
          {page.subtitle ? <>{page.title}<span className="doc-subtitle">{page.subtitle}</span></> : (page.heading ?? page.title)}
        </h1>
        {page.body}
        {files && page.files ? (
          <>
            <h2 id={files.id}>{files.title}</h2>
            <FileTable files={page.files} />
          </>
        ) : null}
        {page.next ? <NextPage href={page.next[0]} label={page.next[1]} /> : null}
        {page.source ? <Source {...page.source} /> : null}
      </DocsBody>
    </DocsPage>
  );
}
