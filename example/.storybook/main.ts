import tailwindcss from '@tailwindcss/vite';
import type { StorybookConfig } from '@storybook/react-vite';
import type { MarkdownOptions, StandardSchemaV1 } from '@tigerdata/storybook-addon-md';

const allowedStatuses = new Set(['Stable', 'Beta', 'Deprecated']);

const componentMetadataSchema: StandardSchemaV1<unknown, Record<string, unknown>> = {
  '~standard': {
    version: 1,
    vendor: 'example',
    validate(value) {
      const data = value as Record<string, unknown>;
      const issues: StandardSchemaV1.Issue[] = [];

      if (typeof data.component !== 'string' || !data.component.trim()) {
        issues.push({ message: 'must be a non-empty string', path: ['component'] });
      }
      if (typeof data.status !== 'string' || !allowedStatuses.has(data.status)) {
        issues.push({
          message: `must be one of ${[...allowedStatuses].join(', ')}`,
          path: ['status'],
        });
      }

      return issues.length ? { issues } : { value: data };
    },
  },
};

export const markdownOptions = {
  patterns: ['docs/**/*.md', 'components/**/*.md', '!docs/drafts/**'],
  generatedDir: 'example-markdown-generated',
  stylesheet: '.storybook/markdown.css',
  tagFields: ['category', 'subcategory'],
  sitemap: { title: 'Sitemap' },
  links: { repository: 'https://github.com/timescale/storybook-addon-md/blob/main/example' },
  schema: [{ match: 'components/**/*.metadata.md', schema: componentMetadataSchema }],
} satisfies MarkdownOptions;

const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../components/*.stories.tsx', '../docs/*.mdx'],
  addons: [
    '@storybook/addon-docs',
    {
      name: '@tigerdata/storybook-addon-md',
      options: markdownOptions,
    },
  ],
  typescript: { reactDocgen: 'react-docgen-typescript' },

  viteFinal: (config) => ({
    ...config,
    plugins: [...(config.plugins ?? []), tailwindcss()],
    optimizeDeps: {
      ...config.optimizeDeps,
      include: [...(config.optimizeDeps?.include ?? []), 'clsx', 'class-variance-authority'],
    },
  }),
};

export default config;
