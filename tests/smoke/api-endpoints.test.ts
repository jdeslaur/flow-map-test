/**
 * Layer 1: API smoke tests — verify every Cribl endpoint the app depends on
 * is reachable and returns the expected data shape.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { criblApi } from '../helpers/cribl-api';

interface Group {
  id: string;
  name?: string;
  type?: string;
}

interface Input {
  id: string;
  type: string;
}

interface Pipeline {
  id: string;
}

interface Output {
  id: string;
  type: string;
}

interface RoutesTable {
  id: string;
  routes?: Array<{ id: string; pipeline: string }>;
}

let api: ReturnType<typeof criblApi>;

beforeAll(() => {
  api = criblApi();
});

describe('Cribl API — endpoint reachability', () => {
  it('GET /master/groups returns groups array', async () => {
    const res = await api.get<{ items: Group[] }>('/master/groups');
    expect(res.items).toBeDefined();
    expect(Array.isArray(res.items)).toBe(true);
    expect(res.items.length).toBeGreaterThan(0);

    const group = res.items[0];
    expect(group).toHaveProperty('id');
    expect(typeof group.id).toBe('string');
  });
});

describe('Cribl API — group data endpoints', () => {
  let streamGroupId: string;

  beforeAll(async () => {
    const res = await api.get<{ items: Group[] }>('/master/groups');
    const streamGroup = res.items.find((g) => g.type === 'stream');
    if (!streamGroup) {
      throw new Error('No Stream group found — these tests need at least one Stream worker group');
    }
    streamGroupId = streamGroup.id;
  });

  it('GET /m/:gid/system/inputs returns inputs', async () => {
    const res = await api.get<{ items: Input[] }>(`/m/${streamGroupId}/system/inputs`);
    expect(res.items).toBeDefined();
    expect(Array.isArray(res.items)).toBe(true);

    if (res.items.length > 0) {
      expect(res.items[0]).toHaveProperty('id');
      expect(res.items[0]).toHaveProperty('type');
    }
  });

  it('GET /m/:gid/pipelines returns pipelines', async () => {
    const res = await api.get<{ items: Pipeline[] }>(`/m/${streamGroupId}/pipelines`);
    expect(res.items).toBeDefined();
    expect(Array.isArray(res.items)).toBe(true);

    if (res.items.length > 0) {
      expect(res.items[0]).toHaveProperty('id');
    }
  });

  it('GET /m/:gid/system/outputs returns outputs', async () => {
    const res = await api.get<{ items: Output[] }>(`/m/${streamGroupId}/system/outputs`);
    expect(res.items).toBeDefined();
    expect(Array.isArray(res.items)).toBe(true);

    if (res.items.length > 0) {
      expect(res.items[0]).toHaveProperty('id');
      expect(res.items[0]).toHaveProperty('type');
    }
  });

  it('GET /m/:gid/routes returns route tables with nested routes', async () => {
    const res = await api.get<{ items: RoutesTable[] }>(`/m/${streamGroupId}/routes`);
    expect(res.items).toBeDefined();
    expect(Array.isArray(res.items)).toBe(true);

    if (res.items.length > 0) {
      const table = res.items[0];
      expect(table).toHaveProperty('id');
      if (table.routes && table.routes.length > 0) {
        expect(table.routes[0]).toHaveProperty('id');
        expect(table.routes[0]).toHaveProperty('pipeline');
      }
    }
  });
});

describe('Cribl API — metrics endpoint', () => {
  it('POST /system/metrics/query returns results', async () => {
    const body = {
      earliest: '-5m',
      latest: 'now',
      aggs: {
        aggregations: ['max("health.inputs").as("healthIn")'],
        cumulative: true,
        splitBys: ['input'],
      },
    };

    const res = await api.post<{ results: unknown[] }>('/system/metrics/query', body);
    expect(res).toHaveProperty('results');
    expect(Array.isArray(res.results)).toBe(true);
  });
});
