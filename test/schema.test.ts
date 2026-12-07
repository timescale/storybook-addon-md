import { test, type TestContext } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { StandardSchemaV1 } from '../src/index.ts';
import { discover } from '../src/content.ts';
import { generate } from '../src/generator.ts';
import { readMarkdown, validateFrontmatter } from '../src/node.ts';
import { stories, watchDocumentation } from '../src/preset.ts';

function makeSchema<Output = Record<string, unknown>>(
  validate: (
    value: unknown,
  ) => StandardSchemaV1.Result<Output> | Promise<StandardSchemaV1.Result<Output>>,
): StandardSchemaV1<unknown, Output> {
  return {
    '~standard': {
      version: 1,
      vendor: 'test',
      validate,
    },
  };
}

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sbmd-schema-'));

  t.onTestFinished(() => rm(root, { recursive: true, force: true }));

  const config = {
    root,
    patterns: ['**/*.md'],
    output: path.join(root, '.storybook/markdown-generated'),
  };
  const put = async (name: string, content = '') => {
    const file = path.join(root, name);

    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);

    return file;
  };

  return { root, config, put };
}

async function until(check: () => boolean | Promise<boolean>) {
  const start = Date.now();

  while (Date.now() - start < 10000) {
    if (await check()) return;

    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  assert.fail('Timed out waiting for file watcher');
}

test('single schema validates frontmatter and formats nested path issues', async (t) => {
  const { config, put } = await fixture(t);
  const schema = makeSchema((input) => {
    const data = input as Record<string, unknown>;
    const issues: StandardSchemaV1.Issue[] = [];

    if (typeof data.description !== 'string' || !data.description.trim()) {
      issues.push({ message: 'Required', path: ['description'] });
    }
    if (Array.isArray(data.links) && data.links[0] === '') {
      issues.push({
        message: 'Invalid URL',
        path: [{ key: 'links' }, 0, { key: 'href' }],
      });
    }
    if (data.status && !['Stable', 'Beta'].includes(String(data.status))) {
      issues.push({ message: 'Unsupported status' });
    }

    return issues.length ? { issues } : { value: data };
  });

  await put('guide.md', '---\ntitle: Guides/Intro\ndescription: Good summary\n---\n# Intro');

  const docs = await discover({ ...config, schema });

  assert.equal(docs.length, 1);
  assert.equal(docs[0].metadata.description, 'Good summary');

  await put('guide.md', '---\nstatus: Draft\nlinks:\n  - ""\n---\n# Bad');

  await assert.rejects(
    discover({ ...config, schema }),
    /\[storybook-addon-md\].*guide\.md: frontmatter schema validation failed: description: Required; links\[0\]\.href: Invalid URL; Unsupported status/,
  );
});

test('schema transforms and defaults flow into discovered metadata, titles, stories, and generated output', async (t) => {
  const { config, put, root } = await fixture(t);

  await put('Button.stories.tsx', 'export default { title: "Components/Button" };');
  await put('guide.md', '---\n---\n# Body');
  await put('button.md', '---\n---\n# Button');

  const schema = [
    {
      match: 'guide.md',
      schema: makeSchema((input) => ({
        value: {
          ...(input as Record<string, unknown>),
          title: 'Guides/From Schema',
          status: 'Stable',
        },
      })),
    },
    {
      match: 'button.md',
      schema: makeSchema((input) => ({
        value: {
          ...(input as Record<string, unknown>),
          stories: './Button.stories.tsx',
        },
      })),
    },
  ];

  const docs = await discover({ ...config, schema });

  assert.equal(docs.find((doc) => doc.source === 'guide.md')!.title, 'Guides/From Schema');
  assert.equal(docs.find((doc) => doc.source === 'guide.md')!.metadata.status, 'Stable');
  assert.deepEqual(docs.find((doc) => doc.source === 'button.md')!.stories, [
    path.join(root, 'Button.stories.tsx'),
  ]);

  await generate({ ...config, schema });

  const guideContent = await readFile(path.join(config.output, 'status.js'), 'utf8');

  assert.equal(guideContent, 'export {};\n');
});

test('glob-scoped rules run every matching rule in order and skip unmatched files', async (t) => {
  const { config, put } = await fixture(t);
  const srcCalls: string[] = [];
  let docsCalls = 0;

  await put('src/Button.metadata.md', '---\nstatus: Stable\n---\n# Button');
  await put('src/Button.stories.tsx', 'export default {};');
  await put('docs/Guide.md', '---\ntitle: Guides/Intro\n---\n# Guide');
  await put('notes/Scratch.md', 'Plain note without frontmatter');

  const schema = [
    {
      match: ['src/**/*.md', '!src/ignored/**'],
      schema: makeSchema((input) => {
        srcCalls.push('base');
        const data = input as Record<string, unknown>;

        return { value: { ...data, scope: 'src' } };
      }),
    },
    {
      match: 'src/**/*.metadata.md',
      schema: makeSchema((input) => {
        srcCalls.push('metadata');
        const data = input as Record<string, unknown>;

        if (data.scope !== 'src') {
          return { issues: [{ message: 'expected previous rule output', path: ['scope'] }] };
        }

        return { value: { ...data, validated: true } };
      }),
    },
    {
      match: 'docs/**/*.md',
      schema: makeSchema((input) => {
        docsCalls++;
        const data = input as Record<string, unknown>;

        if (!data.title) {
          return { issues: [{ message: 'Required', path: ['title'] }] };
        }

        return { value: data };
      }),
    },
  ];

  const docs = await discover({ ...config, schema });

  assert.equal(docs.length, 3);
  assert.deepEqual(srcCalls, ['base', 'metadata']);
  assert.equal(docsCalls, 1);
  assert.deepEqual(docs.find((doc) => doc.source === 'src/Button.metadata.md')!.metadata, {
    status: 'Stable',
    scope: 'src',
    validated: true,
  });
  assert.deepEqual(docs.find((doc) => doc.source === 'notes/Scratch.md')!.metadata, {});
});

test('negative globs in schema rule match exclude files', async (t) => {
  const { config, put } = await fixture(t);

  await put('docs/public.md', '---\ndescription: Public\n---\n# Public');
  await put('docs/legacy/old.md', '# No frontmatter');

  const docs = await discover({
    ...config,
    schema: [
      {
        match: ['docs/**/*.md', '!docs/legacy/**'],
        schema: makeSchema((input) => {
          const data = input as Record<string, unknown>;

          return data.description
            ? { value: data }
            : { issues: [{ message: 'Required', path: ['description'] }] };
        }),
      },
    ],
  });

  assert.equal(docs.length, 2);
});

test('async Standard Schema validators are awaited', async (t) => {
  const { config, put } = await fixture(t);

  await put('async.md', '---\nstatus: Beta\n---\n# Async');

  const asyncSchema = makeSchema(async (input) => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    const data = input as Record<string, unknown>;

    return { value: { ...data, checked: true } };
  });

  const [doc] = await discover({ ...config, schema: asyncSchema });

  assert.equal(doc.metadata.checked, true);
});

test('schema output is re-checked for built-in invariants and JSON serializability', async (t) => {
  const { config, put } = await fixture(t);

  await put('doc.md', '---\nstatus: Stable\n---\n# Doc');

  await assert.rejects(
    discover({
      ...config,
      schema: makeSchema(() => ({ value: 'not-an-object' as unknown as Record<string, unknown> })),
    }),
    /frontmatter schema must return a mapping/,
  );

  await assert.rejects(
    discover({
      ...config,
      schema: makeSchema(() => ({ value: { UpperCase: true } })),
    }),
    /frontmatter keys must be lowercase: UpperCase/,
  );

  await assert.rejects(
    discover({
      ...config,
      schema: makeSchema(() => ({ value: { tags: [''] } })),
    }),
    /tags must be an array of non-empty strings/,
  );

  await assert.rejects(
    discover({
      ...config,
      schema: makeSchema(() => ({ value: { count: Number.POSITIVE_INFINITY } })),
    }),
    /metadata numbers must be finite/,
  );

  await assert.rejects(
    discover({
      ...config,
      schema: makeSchema(() => {
        throw new Error('boom');
      }),
    }),
    /frontmatter schema threw an error: boom/,
  );
});

test('invalid schema option shapes fail at config validation time', async (t) => {
  const { root, put } = await fixture(t);

  await put('doc.md', '# Doc');

  const validSchema = makeSchema((input) => ({ value: input as Record<string, unknown> }));

  for (const invalid of [
    null,
    'not-a-schema',
    {},
    { '~standard': { version: 2, vendor: 'x', validate: () => ({ value: {} }) } },
    [],
    [{ match: 'docs/**/*.md' }],
    [{ match: '', schema: validSchema }],
    [{ match: '/abs/*.md', schema: validSchema }],
    [{ match: '../escape/*.md', schema: validSchema }],
    [{ match: '!docs/**', schema: validSchema }],
    [{ match: 'docs/**/*.md', schema: validSchema, extra: true }],
  ]) {
    await assert.rejects(
      stories([], {
        configDir: path.join(root, '.storybook'),
        patterns: ['**/*.md'],
        schema: invalid as never,
      }),
      /schema must be a Standard Schema v1 validator/,
    );
  }
});

test('node API readMarkdown and validateFrontmatter support schema validation', async (t) => {
  const { root, put } = await fixture(t);

  await put('docs/Guide.md', '---\nstatus: Beta\n---\n# Guide');

  const schema = [
    {
      match: 'docs/**/*.md',
      schema: makeSchema((input) => {
        const data = input as Record<string, unknown>;

        if (data.status !== 'Stable') {
          return { issues: [{ message: 'Must be Stable', path: ['status'] }] };
        }

        return { value: { ...data, normalized: true } };
      }),
    },
  ];

  await assert.rejects(
    readMarkdown('docs/Guide.md', root, { schema }),
    /frontmatter schema validation failed: status: Must be Stable/,
  );

  const valid = await validateFrontmatter(
    { status: 'Stable' },
    'virtual.md',
    schema,
    'docs/Guide.md',
  );

  assert.deepEqual(valid, { status: 'Stable', normalized: true });
});

test('watcher reports schema validation errors and recovers when fixed', async (t) => {
  const { config, put } = await fixture(t);
  const schema = makeSchema((input) => {
    const data = input as Record<string, unknown>;

    if (data.status !== 'Stable') {
      return { issues: [{ message: 'Expected Stable', path: ['status'] }] };
    }

    return { value: data };
  });

  await put('guide.md', '---\nstatus: Stable\n---\n# Guide');
  await generate({ ...config, schema });

  const errors: string[] = [];
  const watcher = watchDocumentation(
    { ...config, schema },
    { onError: (error) => errors.push(error.message) },
  );

  t.onTestFinished(() => watcher.close());
  await watcher.ready;

  await put('guide.md', '---\nstatus: Draft\n---\n# Guide');
  await until(() => errors.length > 0);

  assert.match(errors.at(-1)!, /frontmatter schema validation failed: status: Expected Stable/);
  assert.match(await readFile(path.join(config.output, 'status.js'), 'utf8'), /throw new Error/);

  await put('guide.md', '---\nstatus: Stable\n---\n# Guide');
  await until(
    async () => (await readFile(path.join(config.output, 'status.js'), 'utf8')) === 'export {};\n',
  );
});
