import type { SchemaOption } from './schema.js';

export type { FrontmatterSchema, SchemaOption, SchemaRule } from './schema.js';
export type { StandardSchemaV1 } from './types.js';

export interface LinkOptions {
  documents?: boolean;
  repository?: string;
}

export interface SitemapOptions {
  title?: string;
  groupBy?: string[];
  uncategorized?: string | false;
}

export interface MarkdownOptions {
  tagFields?: string[];
  manifests?: boolean;
  generatedDir?: string;
  patterns: string[];
  stylesheet?: string;
  root?: string;
  presentation?: string;
  links?: LinkOptions;
  sitemap?: boolean | SitemapOptions;
  schema?: SchemaOption;
}
