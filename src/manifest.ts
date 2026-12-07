import type { StorybookConfigRaw } from 'storybook/internal/types';
import type { ContentOptions, DiscoveredDocument } from './content.js';
import type { SitemapData, SitemapGroup, SitemapItem } from './types.js';
import path from 'node:path';
import { slash } from './content.js';
import { pageFile } from './generator.js';
import { buildSitemap, resolveSitemapOptions } from './sitemap.js';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function formatSitemapItems(items: SitemapItem[]) {
  return items
    .map((item) => {
      const label = item.href ? `[${item.title}](${item.href})` : item.title;
      const status = item.status ? ` (${item.status})` : '';
      const description = item.description ? ` - ${item.description}` : '';

      return `- ${label}${status}${description}`;
    })
    .join('\n');
}

function formatSitemapGroup(group: SitemapGroup, depth: number): string {
  const heading = '#'.repeat(Math.min(depth + 2, 6));
  const sections = [`${heading} ${group.label}`];

  if (group.items.length) sections.push(formatSitemapItems(group.items));
  for (const child of group.groups) sections.push(formatSitemapGroup(child, depth + 1));

  return sections.join('\n\n');
}

function formatSitemapMarkdown(sitemap: SitemapData) {
  const title = sitemap.title.split('/').at(-1) ?? sitemap.title;
  const sections = [`# ${title}`];

  for (const group of sitemap.groups) sections.push(formatSitemapGroup(group, 0));

  if (sitemap.uncategorized?.items.length) {
    sections.push(
      `## ${sitemap.uncategorized.label}\n\n${formatSitemapItems(sitemap.uncategorized.items)}`,
    );
  }

  return `${sections.join('\n\n')}\n`;
}

export async function updateManifests(
  manifests: NonNullable<StorybookConfigRaw['experimental_manifests']>,
  documents: DiscoveredDocument[],
  config: ContentOptions,
) {
  const pages = new Map<string, DiscoveredDocument[]>();
  const pageGroups = new Map<
    string,
    { title?: string; story?: string; documents: DiscoveredDocument[] }
  >();

  for (const document of documents) {
    if (!document.stories.length) {
      const key = `doc:${document.source}`;
      const file = path.join(config.output, pageFile(key));

      if (!pages.has(file)) pages.set(file, []);
      pages.get(file)!.push(document);
      pageGroups.set(key, { title: document.title, documents: [document] });
    }

    for (const story of document.stories) {
      const key = `story:${slash(path.relative(config.root, story))}`;
      const file = path.join(config.output, pageFile(key));

      if (!pages.has(file)) pages.set(file, []);
      pages.get(file)!.push(document);

      if (!pageGroups.has(key)) pageGroups.set(key, { story, documents: [] });
      pageGroups.get(key)!.documents.push(document);
    }
  }

  const sitemapOptions = resolveSitemapOptions(config.sitemap, config.tagFields);
  const sitemapFile = sitemapOptions ? path.join(config.output, pageFile('sitemap')) : undefined;
  const sitemapContent = sitemapOptions
    ? formatSitemapMarkdown(await buildSitemap([...pageGroups.values()], sitemapOptions, config))
    : undefined;

  function update<T extends object>(manifest: T) {
    if (!('docs' in manifest) || !isRecord(manifest.docs)) return manifest;

    return {
      ...manifest,
      docs: Object.fromEntries(
        Object.entries(manifest.docs).map(([id, entry]) => {
          if (!isRecord(entry) || typeof entry.path !== 'string') return [id, entry];

          const resolved = path.resolve(entry.path);

          if (sitemapFile && resolved === sitemapFile && sitemapContent !== undefined) {
            const replacement = { ...entry };

            delete replacement.summary;
            delete replacement.error;

            return [id, { ...replacement, content: sitemapContent }];
          }

          const matched = pages.get(resolved);

          if (!matched) return [id, entry];

          const summaries = matched.flatMap((document) =>
            typeof document.metadata.description === 'string'
              ? [document.metadata.description]
              : [],
          );
          const replacement = { ...entry };

          delete replacement.summary;
          delete replacement.error;

          return [
            id,
            {
              ...replacement,
              content: matched.map((document) => document.original).join('\n\n'),
              ...(summaries.length ? { summary: summaries.join('\n\n') } : {}),
            },
          ];
        }),
      ),
    };
  }

  return {
    ...manifests,
    ...(isRecord(manifests.docs) && manifests.docs.v === 0 ? { docs: update(manifests.docs) } : {}),
    ...(manifests.components?.v === 0
      ? {
          components: {
            ...manifests.components,
            components: Object.fromEntries(
              Object.entries(manifests.components.components).map(([id, component]) => [
                id,
                update(component),
              ]),
            ),
          },
        }
      : {}),
  };
}
