import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DocsBody, DocsPage } from 'fumadocs-ui/layouts/docs/page';
import { loadPage, paths } from '@/lib/pages';
import { SITE } from '../../../config.mjs';
import { sizeLabel } from '../../../links.mjs';

type Props = { params: Promise<{ slug: string[] }> };
const pathOf = async (params: Props['params']) => `/${(await params).slug.join('/')}/`;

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
      images: [{ url: '/brand/social-card.png', width: 1200, height: 630, alt: 'Avatar Spec: avatars that show what an agent is doing. Six sample avatars, each labelled with its state.' }],
    },
    twitter: { card: 'summary_large_image' },
  };
}

export default async function Page({ params }: Props) {
  const page = await loadPage(await pathOf(params));
  if (!page) notFound();
  const files = page.files && { id: 'files', title: 'Files' };
  return (
    <DocsPage footer={{ enabled: false }} toc={[...page.toc, ...(files ? [{ title: files.title, url: `#${files.id}`, depth: 2 }] : [])]}>
      <DocsBody id="content">
        <h1>
          {page.subtitle ? <>{page.title}<span className="doc-subtitle">{page.subtitle}</span></> : (page.heading ?? page.title)}
        </h1>
        {page.body}
        {files && page.files ? (
          <>
            <h2 id={files.id}>{files.title}</h2>
            <table className="files">
              <thead><tr><th scope="col">File</th><th scope="col" className="num">Size</th></tr></thead>
              <tbody>{page.files.map((f) => <tr key={f.name}><td><a href={f.href}><code>{f.name}</code></a></td><td className="num">{sizeLabel(f)}</td></tr>)}</tbody>
            </table>
          </>
        ) : null}
        {page.source ? (
          <p className="doc-source">
            Source: <a href={page.source.href} rel="noreferrer"><code>{page.source.file}</code></a>
            {page.source.raw ? <> · <a href={page.source.raw}>Markdown</a></> : null}
          </p>
        ) : null}
      </DocsBody>
    </DocsPage>
  );
}
