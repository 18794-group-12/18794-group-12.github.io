import { source } from '@/lib/source';
import { createFromSource } from 'fumadocs-core/search/server';

// the index is written to a file at build time and searched in the browser
export const revalidate = false;
export const { staticGET: GET } = createFromSource(source);
