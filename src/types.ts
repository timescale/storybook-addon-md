import type { ComponentType, ReactNode } from 'react';

export interface MarkdownDocument {
  source: string;
  markdown: string;
  heading?: string;
  metadata: Record<string, unknown>;
}

export interface LayoutProps {
  documents: MarkdownDocument[];
  title: string;
  attached: boolean;
  children: ReactNode;
  examples: ReactNode;
  heading?: ReactNode;
  tagFields?: string[];
}

export interface SitemapItem {
  title: string;
  href?: string;
  source: string;
  attached: boolean;
  description?: string;
  status?: string;
  tags: string[];
  metadata: Record<string, unknown>;
}

export interface SitemapGroup {
  label: string;
  field: string;
  items: SitemapItem[];
  groups: SitemapGroup[];
}

export interface SitemapData {
  title: string;
  groups: SitemapGroup[];
  uncategorized?: {
    label: string;
    items: SitemapItem[];
  };
}

export interface SitemapProps {
  sitemap: SitemapData;
}

export interface Presentation {
  Layout?: ComponentType<LayoutProps>;
  MarkdownRenderer?: ComponentType<MarkdownDocument>;
  Sitemap?: ComponentType<SitemapProps>;
}
