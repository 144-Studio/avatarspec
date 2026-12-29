// The sidebar's pages that are not one of the repository's Markdown files: /docs/, the schemas, the brand and the licence.
import type { ReactNode } from 'react';
import { DOCS_HUB } from '../../config.mjs';
import { sizeLabel } from '../../links.mjs';
import { markSvg } from '../../shell.mjs';
import { SiteLink } from './link';

export type FileRow = { name: string; href: string; size?: number };

/** A folder's files. */
export function FileTable({ files }: { files: FileRow[] }) {
  return (
    <table className="files">
      <thead><tr><th scope="col">File</th><th scope="col" className="num">Size</th></tr></thead>
      <tbody>{files.map((f) => <tr key={f.name}><td><a href={f.href}><code>{f.name}</code></a></td><td className="num">{sizeLabel(f)}</td></tr>)}</tbody>
    </table>
  );
}

/** The link at the end of a page to the one to read after it. */
export function NextPage({ href, label }: { href: string; label: string }) {
  return <p className="next"><a href={href}>Next: {label}<span aria-hidden="true"> →</span></a></p>;
}

/** Where a page's words live in the repository. */
export function Source({ href, name, raw }: { href: string; name: string; raw?: string | null }) {
  return (
    <p className="doc-source">
      Source: <a href={href} rel="noreferrer"><code>{name}</code></a>
      {raw ? <> · <a href={raw}>Markdown</a></> : null}
    </p>
  );
}

/** The three ways in, pointing at what exists today. */
export function DocsHub({ has }: { has: (path: string) => boolean }) {
  return (
    <>
      <p className="lede">What would you like to do?</p>
      <ul className="paths paths-docs">
        {DOCS_HUB.map(({ kicker, title, text, links }) => (
          <li key={kicker} className="path">
            <p className="path-kicker">{kicker}</p>
            <h2>{title}</h2>
            <p>{text}</p>
            <ul>{links.filter(([href]) => has(href.split('#')[0])).map(([href, label]) => <li key={href}><SiteLink href={href}>{label}</SiteLink></li>)}</ul>
          </li>
        ))}
      </ul>
      {has('/docs/npm/') ? <p>Install from npm: see <SiteLink href="/docs/npm/">npm packages</SiteLink>.</p> : null}
    </>
  );
}

const Mark = ({ id, eyes }: { id: string; eyes?: boolean }) => <span className="contents" dangerouslySetInnerHTML={{ __html: markSvg(id, eyes) }} />;

export function BrandMarks() {
  return (
    <>
    <div className="brand-marks">
      <figure><div className="brand-tile"><Mark id="mark-brand-a" /></div><figcaption><a href="/brand/mark.svg">mark.svg</a> · 20 px and up</figcaption></figure>
      <figure><div className="brand-tile"><Mark id="mark-brand-b" eyes={false} /></div><figcaption><a href="/brand/mark-16.svg">mark-16.svg</a> · under 20 px</figcaption></figure>
      <figure className="brand-wide"><div className="brand-tile brand-word"><span className="brand"><Mark id="mark-brand-c" /><span>avatarspec</span></span></div><figcaption>The wordmark, set in Anybody</figcaption></figure>
    </div>
    <div className="brand-type">
      <figure><div className="brand-tile"><span className="is-headline">Give any agent a face</span></div><figcaption>Anybody, for headlines</figcaption></figure>
      <figure><div className="brand-tile"><span className="is-text">See what it’s doing at a glance.</span></div><figcaption>Atkinson Hyperlegible Next, for everything else</figcaption></figure>
      <figure><div className="brand-tile"><code className="is-code">state="thinking"</code></div><figcaption>Atkinson Hyperlegible Mono, for code</figcaption></figure>
    </div>
    </>
  );
}

const files: [string, string][] = [['/brand/tokens.css', 'tokens.css'], ['/brand/mark.svg', 'mark.svg'], ['/brand/mark-16.svg', 'mark-16.svg'], ['/favicon.svg', 'favicon.svg']];
export function BrandFiles() {
  return (
    <p className="doc-source">
      Files: {files.map(([href, name]): ReactNode => <span key={name}><a href={href}><code>{name}</code></a> · </span>)}
      fonts, all under the SIL Open Font License: <a href="/type/licenses/Anybody-OFL.txt">Anybody</a>, <a href="/type/licenses/Atkinson-Hyperlegible-Next-OFL.txt">Atkinson Hyperlegible Next</a>, <a href="/type/licenses/Atkinson-Hyperlegible-Mono-OFL.txt">Atkinson Hyperlegible Mono</a>
    </p>
  );
}

export function Licence({ text }: { text: string }) {
  return (
    <>
      <p>
        The specification text, schemas, code and tests are under the Apache License 2.0, below. The sample art and fixtures are
        under <a href="/LICENSES/CC0-1.0.txt">CC0 1.0</a>, except the four people in the <a href="/gallery/worlds/corner/">street corner</a>: they are Microsoft's,
        under the <a href="/gallery/worlds/people/LICENSE.md">MIT license</a>. Neither license covers the Avatar Spec name: see <SiteLink href="/governance/trademarks/">Trademarks</SiteLink>.
      </p>
      <pre className="license">{text}</pre>
    </>
  );
}
