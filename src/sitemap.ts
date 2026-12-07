import type { ContentOptions, DiscoveredDocument } from './content.js';
import type { SitemapData, SitemapGroup, SitemapItem } from './types.js';
import { fieldValues, pageTarget } from './content.js';

export interface ResolvedSitemapOptions {
  title: string;
  groupBy: string[];
  uncategorized: string | false;
}

export interface PageGroup {
  title?: string;
  story?: string;
  documents: DiscoveredDocument[];
}

const compareText = (left: string, right: string) =>
  left.localeCompare(right, undefined, { sensitivity: 'base' }) ||
  (left < right ? -1 : left > right ? 1 : 0);

const compareItems = (left: SitemapItem, right: SitemapItem) =>
  compareText(left.title, right.title) || compareText(left.source, right.source);

export function resolveSitemapOptions(
  sitemap: ContentOptions['sitemap'],
  tagFields: string[] = [],
): ResolvedSitemapOptions | undefined {
  if (!sitemap) return undefined;

  const options = sitemap === true ? {} : sitemap;

  return {
    title: options.title?.trim() || 'Sitemap',
    groupBy: options.groupBy ?? (tagFields.length ? tagFields : ['tags']),
    uncategorized: options.uncategorized === undefined ? 'Uncategorized' : options.uncategorized,
  };
}

function collectValues(documents: DiscoveredDocument[], field: string) {
  return [...new Set(documents.flatMap((document) => fieldValues(document.metadata, field)))];
}

function collectTags(documents: DiscoveredDocument[], tagFields: string[]) {
  const statuses = new Set(
    documents.flatMap(({ metadata }) =>
      typeof metadata.status === 'string' && metadata.status.trim() ? [metadata.status.trim()] : [],
    ),
  );
  const tags = [
    ...new Set(
      documents.flatMap(({ metadata }) =>
        ['tags', ...tagFields].flatMap((field) => fieldValues(metadata, field)),
      ),
    ),
  ];

  return {
    status: [...statuses][0],
    tags: tags.filter((tag) => !statuses.has(tag)),
  };
}

function mergeMetadata(documents: DiscoveredDocument[]) {
  const merged: Record<string, unknown> = {};

  for (const document of documents) {
    for (const [key, value] of Object.entries(document.metadata)) {
      if (!(key in merged)) merged[key] = value;
    }
  }

  return merged;
}

function groupEntries(
  entries: { item: SitemapItem; documents: DiscoveredDocument[] }[],
  fields: string[],
): { groups: SitemapGroup[]; direct: SitemapItem[] } {
  if (!fields.length) {
    return {
      groups: [],
      direct: entries.map(({ item }) => item).sort(compareItems),
    };
  }

  const [field, ...rest] = fields;
  const buckets = new Map<string, { item: SitemapItem; documents: DiscoveredDocument[] }[]>();
  const direct: SitemapItem[] = [];

  for (const entry of entries) {
    const values = collectValues(entry.documents, field);

    if (!values.length) {
      direct.push(entry.item);
      continue;
    }

    for (const value of values) {
      if (!buckets.has(value)) buckets.set(value, []);
      buckets.get(value)!.push(entry);
    }
  }

  const groups: SitemapGroup[] = [...buckets.entries()]
    .sort(([left], [right]) => compareText(left, right))
    .map(([label, bucket]) => {
      const nested = groupEntries(bucket, rest);

      return {
        label,
        field,
        items: nested.direct,
        groups: nested.groups,
      };
    });

  return { groups, direct: direct.sort(compareItems) };
}

export async function buildSitemap(
  pages: PageGroup[],
  options: ResolvedSitemapOptions,
  { docsName = 'Docs', tagFields = [] }: Pick<ContentOptions, 'docsName' | 'tagFields'>,
): Promise<SitemapData> {
  const titles = new Map<string, Promise<{ id?: string; title?: string } | undefined>>();
  const entries = await Promise.all(
    pages.map(async (page) => {
      const target = await pageTarget(page, docsName, titles);
      const description = page.documents
        .flatMap(({ metadata }) =>
          typeof metadata.description === 'string' && metadata.description.trim()
            ? [metadata.description.trim()]
            : [],
        )
        .join(' ');
      const { status, tags } = collectTags(page.documents, tagFields);
      const item: SitemapItem = {
        title: target.title,
        ...(target.href ? { href: target.href } : {}),
        source: page.documents[0].source,
        attached: Boolean(page.story),
        ...(description ? { description } : {}),
        ...(status ? { status } : {}),
        tags,
        metadata: mergeMetadata(page.documents),
      };

      return { item, documents: page.documents };
    }),
  );

  const root = groupEntries(entries, options.groupBy);

  return {
    title: options.title,
    groups: root.groups,
    ...(options.uncategorized !== false && root.direct.length
      ? { uncategorized: { label: options.uncategorized, items: root.direct } }
      : {}),
  };
}
