'use client';
import Link from 'next/link';
import { createContext, use, type ComponentProps, type ReactNode } from 'react';

const Paths = createContext<string[]>([]);
export function PathsProvider({ paths, children }: { paths: string[]; children: ReactNode }) {
  return <Paths value={paths}>{children}</Paths>;
}

/** Only the pages built here can be opened without a full page load. Every other address on the site gets a plain link. */
export function SiteLink({ href = '', prefetch, ...rest }: ComponentProps<'a'> & { prefetch?: boolean }) {
  const inApp = use(Paths).includes(href.split('#')[0]);
  if (inApp) return <Link href={href} prefetch={prefetch} {...rest} />;
  return <a href={href} rel={/^https?:/.test(href) ? 'noreferrer' : undefined} {...rest} />;
}
