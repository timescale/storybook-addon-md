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

export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly '~standard': StandardSchemaV1.Props<Input, Output>;
}

export namespace StandardSchemaV1 {
  export interface Props<Input = unknown, Output = Input> {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => Result<Output> | Promise<Result<Output>>;
    readonly types?: Types<Input, Output> | undefined;
  }

  export type Result<Output> = SuccessResult<Output> | FailureResult;

  export interface SuccessResult<Output> {
    readonly value: Output;
    readonly issues?: undefined;
  }

  export interface FailureResult {
    readonly issues: ReadonlyArray<Issue>;
  }

  export interface Issue {
    readonly message: string;
    readonly path?: ReadonlyArray<PropertyKey | PathSegment> | undefined;
  }

  export interface PathSegment {
    readonly key: PropertyKey;
  }

  export interface Types<Input = unknown, Output = Input> {
    readonly input: Input;
    readonly output: Output;
  }
}
