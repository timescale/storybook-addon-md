import { test } from 'vitest';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { generate, pageFile } from '../src/generator.ts';
import { stories } from '../src/preset.ts';
import { buildSitemap, resolveSitemapOptions } from '../src/sitemap.ts';
import { discover } from '../src/content.ts';

async function fixture(t: { onTestFinished: (fn: () => Promise<void> | void) => void }) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sbmd-sitemap-'));

  t.onTestFinished(() => rm(root, { recursive: true, force: true }));

  const config = {
    root,
    patterns: ['**/*.md'],
    output: path.join(root, 'generated'),
  };
  const put = async (relative: string, content = '') => {
    const file = path.join(root, relative);

    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);

    return file;
  };

  return { root, config, put };
}

test('resolveSitemapOptions falls back from groupBy to tagFields to tags', () => {
  assert.equal(resolveSitemapOptions(undefined), undefined);
  assert.equal(resolveSitemapOptions(false), undefined);
  assert.deepEqual(resolveSitemapOptions(true), {
    title: 'Sitemap',
    groupBy: ['tags'],
    uncategorized: 'Uncategorized',
  });
  assert.deepEqual(resolveSitemapOptions(true, ['category', 'subcategory']), {
    title: 'Sitemap',
    groupBy: ['category', 'subcategory'],
    uncategorized: 'Uncategorized',
  });
  assert.deepEqual(
    resolveSitemapOptions(
      { title: 'Docs/Index', groupBy: ['domain', 'tags'], uncategorized: false },
      ['category'],
    ),
    {
      title: 'Docs/Index',
      groupBy: ['domain', 'tags'],
      uncategorized: false,
    },
  );
});

test('sitemap groups standalone and attached pages in nested field order', async (t) => {
  const { config, put } = await fixture(t);

  await put(
    'components/Button.stories.tsx',
    "export default { title: 'Components/Button' };\nexport const Primary = {};",
  );
  await put(
    'components/Button.metadata.md',
    '---\ncategory: Inputs\nsubcategory: [Actions, Controls]\nstatus: Stable\ndescription: Trigger actions.\ntags: [Interactive]\n---\nButton docs',
  );
  await put(
    'components/Toggle.stories.tsx',
    "export default { title: 'Components/Toggle' };\nexport const Primary = {};",
  );
  await put(
    'components/Toggle.metadata.md',
    '---\ncategory: Inputs\ndescription: Switch a boolean.\n---\nToggle docs',
  );
  await put('components/Untitled.stories.tsx', 'export default {};\nexport const Primary = {};');
  await put('components/Untitled.metadata.md', '---\ncategory: Misc\n---\nUntitled docs');
  await put(
    'docs/Intro.md',
    '---\ntitle: Guides/Introduction\ncategory: Guides\nsubcategory: Start\n---\n# Intro',
  );
  await put('docs/Loose.md', '---\ntitle: Guides/Loose\n---\nLoose page');

  const documents = await discover(config);
  const pages = [
    ...documents
      .filter((doc) => !doc.stories.length)
      .map((doc) => ({ title: doc.title, documents: [doc] })),
    ...documents
      .filter((doc) => doc.stories.length)
      .map((doc) => ({ story: doc.stories[0], documents: [doc] })),
  ];

  const sitemap = await buildSitemap(
    pages,
    resolveSitemapOptions(true, ['category', 'subcategory'])!,
    { docsName: 'Reference', tagFields: ['category', 'subcategory'] },
  );

  assert.equal(sitemap.title, 'Sitemap');
  assert.deepEqual(
    sitemap.groups.map((group) => group.label),
    ['Guides', 'Inputs', 'Misc'],
  );

  const guides = sitemap.groups[0];
  assert.equal(guides.field, 'category');
  assert.deepEqual(guides.items, []);
  assert.equal(guides.groups[0].label, 'Start');
  assert.equal(guides.groups[0].field, 'subcategory');
  assert.equal(guides.groups[0].items[0].title, 'Introduction');
  assert.equal(guides.groups[0].items[0].href, '?path=/docs/guides-introduction--reference');
  assert.equal(guides.groups[0].items[0].attached, false);

  const inputs = sitemap.groups[1];
  assert.deepEqual(
    inputs.items.map((item) => item.title),
    ['Toggle'],
  );
  assert.equal(inputs.items[0].href, '?path=/docs/components-toggle--reference');
  assert.equal(inputs.items[0].description, 'Switch a boolean.');
  assert.deepEqual(
    inputs.groups.map((group) => group.label),
    ['Actions', 'Controls'],
  );
  assert.equal(inputs.groups[0].items[0].title, 'Button');
  assert.equal(inputs.groups[0].items[0].href, '?path=/docs/components-button--reference');
  assert.equal(inputs.groups[0].items[0].status, 'Stable');
  assert.equal(inputs.groups[0].items[0].attached, true);
  assert.equal(inputs.groups[1].items[0].title, 'Button');

  const misc = sitemap.groups[2];
  assert.equal(misc.items[0].title, 'Untitled');
  assert.equal(misc.items[0].href, undefined);

  assert.equal(sitemap.uncategorized?.label, 'Uncategorized');
  assert.deepEqual(
    sitemap.uncategorized?.items.map((item) => item.title),
    ['Loose'],
  );
});

test('sitemap merges shared documents attached to the same story and omits uncategorized when false', async (t) => {
  const { config, put } = await fixture(t);

  await put(
    'components/Button.stories.tsx',
    "export default { title: 'Components/Button' };\nexport const Primary = {};",
  );
  await put('components/Button.metadata.md', '---\ncategory: Actions\n---\nButton docs');
  await put(
    'docs/Shared.md',
    '---\nstories: ../components/Button.stories.tsx\nsubcategory: Primary\n---\nShared docs',
  );
  await put('docs/Loose.md', '---\ntitle: Guides/Loose\n---\nLoose page');

  await generate({
    ...config,
    tagFields: ['category', 'subcategory'],
    sitemap: { title: 'Guides/Index', uncategorized: false },
  });

  const mdx = await readFile(path.join(config.output, pageFile('sitemap')), 'utf8');

  assert.match(mdx, /<Meta title="Guides\/Index" \/>/);
  assert.match(mdx, /<SitemapPage sitemap=\{sitemap\} \/>/);

  const match = /import sitemap from '\.\/([^']+)';/.exec(mdx);

  assert.ok(match);

  const dataModule = await readFile(path.join(config.output, match[1]), 'utf8');
  const data = JSON.parse(dataModule.replace(/^export default /, '').replace(/;\n$/, ''));

  assert.equal(data.title, 'Guides/Index');
  assert.equal(data.uncategorized, undefined);
  assert.equal(data.groups.length, 1);
  assert.equal(data.groups[0].label, 'Actions');
  assert.equal(data.groups[0].groups[0].label, 'Primary');
  assert.equal(data.groups[0].groups[0].items[0].title, 'Button');
});

test('sitemap rejects duplicate sidebar title with a standalone page', async (t) => {
  const { config, put } = await fixture(t);

  await put('docs/Sitemap.md', '---\ntitle: Guides/Sitemap\n---\nManual sitemap');

  await assert.rejects(
    generate({ ...config, sitemap: { title: 'Guides/Sitemap' } }),
    /duplicate or empty sitemap title/,
  );
});

test('sitemap rejects malformed configuration', async (t) => {
  const { root } = await fixture(t);

  for (const sitemap of [
    'Sitemap',
    null,
    ['category'],
    { title: '' },
    { title: 123 },
    { groupBy: [] },
    { groupBy: 'category' },
    { groupBy: ['Category'] },
    { uncategorized: '' },
    { uncategorized: true },
    { unknown: true },
  ]) {
    await assert.rejects(
      Reflect.apply(stories, undefined, [
        [],
        { configDir: path.join(root, '.storybook'), patterns: ['**/*.md'], sitemap },
      ]),
      /sitemap must be/,
    );
  }
});
