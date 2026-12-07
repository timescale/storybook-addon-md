import type { StandardSchemaV1 } from './types.js';
import type { Frontmatter } from './content.js';
import path from 'node:path';
import picomatch from 'picomatch';
import { fail, slash } from './content.js';

export type FrontmatterSchema = StandardSchemaV1<unknown, unknown>;

export interface SchemaRule {
  match: string | string[];
  schema: FrontmatterSchema;
}

export type SchemaOption = FrontmatterSchema | SchemaRule[];

export type CompiledSchemaRule = {
  match: (source: string) => boolean;
  schema: FrontmatterSchema;
};

export function isStandardSchema(value: unknown): value is FrontmatterSchema {
  if (typeof value !== 'object' || value === null || !('~standard' in value)) return false;

  const standard = (value as { '~standard': unknown })['~standard'];

  return (
    typeof standard === 'object' &&
    standard !== null &&
    (standard as { version?: unknown }).version === 1 &&
    typeof (standard as { vendor?: unknown }).vendor === 'string' &&
    typeof (standard as { validate?: unknown }).validate === 'function'
  );
}

const isValidPattern = (pattern: unknown): pattern is string =>
  typeof pattern === 'string' &&
  Boolean(pattern) &&
  !path.isAbsolute(pattern) &&
  !pattern.split('/').includes('..');

function isNegativePattern(pattern: string) {
  return pattern.startsWith('!') && !pattern.startsWith('!(');
}

export function validateSchemaOption(option: unknown, source: string): SchemaOption | undefined {
  if (option === undefined) return undefined;

  if (isStandardSchema(option)) return option;

  if (
    !Array.isArray(option) ||
    !option.length ||
    option.some((rule) => {
      if (typeof rule !== 'object' || rule === null || Array.isArray(rule)) return true;

      const keys = Object.keys(rule);

      if (keys.some((key) => key !== 'match' && key !== 'schema')) return true;

      const { match, schema } = rule as { match?: unknown; schema?: unknown };
      const patterns = Array.isArray(match) ? match : [match];

      if (
        !patterns.length ||
        patterns.some((pattern) => !isValidPattern(pattern)) ||
        !patterns.some((pattern) => !isNegativePattern(pattern))
      ) {
        return true;
      }

      if (!isStandardSchema(schema)) return true;

      return false;
    })
  ) {
    throw fail(
      source,
      'schema must be a Standard Schema v1 validator or a non-empty array of { match, schema } rules',
    );
  }

  return option as SchemaRule[];
}

function compileMatcher(match: string | string[]) {
  const patterns = Array.isArray(match) ? match : [match];
  const positive = patterns.filter((pattern) => !isNegativePattern(pattern));
  const negative = patterns
    .filter((pattern) => isNegativePattern(pattern) && !isNegativePattern(pattern.slice(1)))
    .map((pattern) => pattern.slice(1));
  const include = picomatch(
    positive.map((pattern) => path.posix.normalize(pattern)),
    { posix: true },
  );
  const exclude = picomatch(
    negative.map((pattern) => path.posix.normalize(pattern)),
    { posix: true },
  );

  return (source: string) => {
    const normalized = path.posix.normalize(slash(source));

    return include(normalized) && !exclude(normalized);
  };
}

export function compileSchema(
  option: SchemaOption | undefined,
  source: string,
): CompiledSchemaRule[] | undefined {
  const validated = validateSchemaOption(option, source);

  if (!validated) return undefined;

  if (isStandardSchema(validated)) {
    return [{ match: () => true, schema: validated }];
  }

  return validated.map((rule) => ({
    match: compileMatcher(rule.match),
    schema: rule.schema,
  }));
}

function formatPathSegment(segment: PropertyKey | { readonly key: PropertyKey }) {
  const key =
    typeof segment === 'object' && segment !== null && 'key' in segment ? segment.key : segment;

  return typeof key === 'number' ? `[${key}]` : String(key);
}

function formatIssue(issue: StandardSchemaV1.Issue) {
  if (!issue.path?.length) return issue.message;

  const formatted = issue.path.reduce<string>((result, segment, index) => {
    const part = formatPathSegment(segment);

    if (index === 0) return part;

    return part.startsWith('[') ? `${result}${part}` : `${result}.${part}`;
  }, '');

  return `${formatted}: ${issue.message}`;
}

async function runSchema(
  schema: FrontmatterSchema,
  metadata: Frontmatter,
  source: string,
): Promise<Frontmatter> {
  let result;

  try {
    result = await schema['~standard'].validate(metadata);
  } catch (error) {
    throw fail(
      source,
      `frontmatter schema threw an error: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (result.issues?.length) {
    const summary = result.issues.map(formatIssue).join('; ');

    throw fail(source, `frontmatter schema validation failed: ${summary}`);
  }

  const value = 'value' in result ? result.value : metadata;

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw fail(source, 'frontmatter schema must return a mapping');
  }

  return value as Frontmatter;
}

export async function validateFrontmatter(
  metadata: Frontmatter,
  source: string,
  schema: SchemaOption | CompiledSchemaRule[] | undefined,
  relativeSource = source,
): Promise<Frontmatter> {
  if (!schema) return metadata;

  const rules =
    Array.isArray(schema) && typeof schema[0]?.match === 'function'
      ? (schema as CompiledSchemaRule[])
      : compileSchema(schema as SchemaOption, source);

  if (!rules) return metadata;

  let current = metadata;

  for (const rule of rules) {
    if (!rule.match(relativeSource)) continue;

    current = await runSchema(rule.schema, current, source);
  }

  return current;
}
