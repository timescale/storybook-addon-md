import assert from 'node:assert/strict';
import type { StorybookConfig } from '@storybook/react-vite';
import { test } from 'vitest';
import markdown, { type MarkdownAddonConfig, type MarkdownOptions } from '../src/index.ts';

test('default export builds a Storybook addon entry with typed options', () => {
  const options: MarkdownOptions = {
    patterns: ['docs/**/*.md'],
    tagFields: ['category'],
    sitemap: { title: 'Guides/Sitemap' },
    links: { documents: true, repository: 'https://github.com/acme/repo/blob/main' },
  };
  const entry: MarkdownAddonConfig = markdown(options);

  assert.deepEqual(entry, {
    name: '@tigerdata/storybook-addon-md',
    options,
  });

  const config: StorybookConfig = {
    framework: '@storybook/react-vite',
    stories: ['../src/**/*.stories.tsx'],
    addons: ['@storybook/addon-docs', markdown(options)],
  };

  assert.deepEqual(config.addons?.[1], entry);

  // @ts-expect-error patterns is required
  markdown({});

  // @ts-expect-error unknown options are rejected
  markdown({ patterns: ['docs/**/*.md'], unknownOption: true });
});
