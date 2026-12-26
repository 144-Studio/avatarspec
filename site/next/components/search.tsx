'use client';
import { useStaticSearch } from 'fumadocs-core/search/client';
import {
  SearchDialog, SearchDialogClose, SearchDialogContent, SearchDialogHeader, SearchDialogIcon, SearchDialogInput,
  SearchDialogList, SearchDialogOverlay,
} from 'fumadocs-ui/components/dialog/search';
import type { SharedProps } from 'fumadocs-ui/contexts/search';
import { SearchResult } from './search-result';

export default function Search(props: SharedProps) {
  const search = useStaticSearch({ from: '/search.json' });
  return (
    <SearchDialog {...search} {...props}>
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        <SearchDialogList Item={(item) => <SearchResult {...item} />} />
      </SearchDialogContent>
    </SearchDialog>
  );
}
