import type { TSchema } from 'typebox';
import { API_PREFIX, contract, type Operation } from './contract.js';
import { ApiError, LiveEvent } from './schemas.js';

type Json = Record<string, unknown>;

/** Turns the contract into an OpenAPI 3.1 document, which client code generators can read. */
export function buildOpenApi(version: string): Json {
  const components: Json = {};

  // Schemas with a title become shared components, so generated types get sensible names.
  const convert = (node: unknown, isRoot = false): unknown => {
    if (Array.isArray(node)) return node.map((child) => convert(child));
    if (node === null || typeof node !== 'object') return node;
    const { title } = node as { title?: unknown };
    if (typeof title === 'string' && !isRoot) {
      if (!(title in components)) {
        components[title] = {};
        components[title] = convert(node, true);
      }
      return { $ref: `#/components/schemas/${title}` };
    }
    return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, convert(value)]));
  };

  const parameters = (schema: TSchema | undefined, location: 'path' | 'query'): Json[] => {
    if (!schema) return [];
    const { properties, required = [] } = schema as unknown as {
      properties: Record<string, TSchema>;
      required?: string[];
    };
    return Object.entries(properties).map(([name, property]) => ({
      name,
      in: location,
      required: location === 'path' || required.includes(name),
      schema: convert(property),
    }));
  };

  const errorResponse = {
    description: 'Something went wrong',
    content: { 'application/json': { schema: convert(ApiError) } },
  };

  const paths: Record<string, Json> = {};
  for (const [operationId, operation] of Object.entries(contract) as [string, Operation][]) {
    const path = API_PREFIX + operation.path.replace(/:(\w+)/g, '{$1}');
    paths[path] ??= {};
    paths[path][operation.method.toLowerCase()] = {
      operationId,
      tags: [operation.tag],
      summary: operation.summary,
      ...(operation.description ? { description: operation.description } : {}),
      security: operation.access === 'public' ? [] : [{ cookie: [] }, { bearer: [] }],
      parameters: [...parameters(operation.params, 'path'), ...parameters(operation.query, 'query')],
      ...(operation.body
        ? {
            requestBody: {
              required: true,
              content: { 'application/json': { schema: convert(operation.body) } },
            },
          }
        : {}),
      responses: {
        200: {
          description: 'Success',
          content: { 'application/json': { schema: convert(operation.response) } },
        },
        default: errorResponse,
      },
    };
  }

  paths[`${API_PREFIX}/events`] = {
    get: {
      operationId: 'streamEvents',
      tags: ['Live events'],
      summary: 'Server-sent events. The data of each message is one LiveEvent as JSON.',
      security: [{ cookie: [] }, { bearer: [] }],
      responses: {
        200: {
          description: 'A stream that stays open',
          content: { 'text/event-stream': { schema: convert(LiveEvent) } },
        },
        default: errorResponse,
      },
    },
  };

  return {
    openapi: '3.1.0',
    info: {
      title: 'GhiniStreamy API',
      version,
      description: 'Generated from server/src/api/contract.ts. See docs/api.md for the guide.',
    },
    paths,
    components: {
      schemas: Object.fromEntries(Object.entries(components).sort(([a], [b]) => a.localeCompare(b))),
      securitySchemes: {
        cookie: { type: 'apiKey', in: 'cookie', name: 'ghini_session' },
        bearer: { type: 'http', scheme: 'bearer' },
      },
    },
  };
}
