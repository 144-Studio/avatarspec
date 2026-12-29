'use client';
import type { RefObject } from 'react';
import { useStaticSearch } from 'fumadocs-core/search/client';
import {
  SearchDialog, SearchDialogClose, SearchDialogContent, SearchDialogHeader, SearchDialogIcon, SearchDialogInput,
  SearchDialogList, SearchDialogOverlay,
} from 'fumadocs-ui/components/dialog/search';
import type { SharedProps } from 'fumadocs-ui/contexts/search';
import { SearchResult } from './search-result';

/** `typed` is what the reader typed before the box had the focus. The box takes it over then, once. */
export default function Search({ typed, ...props }: SharedProps & { typed: RefObject<string | null> }) {
  const search = useStaticSearch({ from: '/search.json' });
  const take = () => {
    if (typed.current) search.onSearchChange(typed.current);
    typed.current = null;
  };
  return (
    <SearchDialog {...search} {...props}>
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput onFocus={take} />
          <SearchDialogClose>
            <span className="pointer-coarse:hidden">ESC</span>
            <span className="not-pointer-coarse:hidden">close</span>
          </SearchDialogClose>
        </SearchDialogHeader>
        <SearchDialogList Empty={() => <p className="py-12 text-center text-sm">No matches. Try another word.</p>} Item={(item) => <SearchResult {...item} query={search.data?.query} />} />
      </SearchDialogContent>
    </SearchDialog>
  );
}
