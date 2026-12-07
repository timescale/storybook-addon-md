import type { StorybookConfig } from '@storybook/react-vite';
import markdown from '@tigerdata/storybook-addon-md';
import base, { markdownOptions } from '../.storybook/main';

const config: StorybookConfig = {
  ...base,
  docs: { defaultName: 'Reference' },
  features: { componentsManifest: true },
  addons: [
    '@storybook/addon-docs',
    '@storybook/addon-mcp',
    markdown({ ...markdownOptions, manifests: true }),
  ],
};

export default config;
