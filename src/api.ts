declare const CRIBL_API_URL: string;

export interface Group {
  id: string;
  name?: string;
  type?: string;
}

export interface Input {
  id: string;
  type: string;
  disabled?: boolean;
  sendToRoutes?: boolean;
  pipeline?: string;
  output?: string;
}

export interface Pipeline {
  id: string;
  description?: string;
}

export interface Output {
  id: string;
  type: string;
  disabled?: boolean;
}

export interface Route {
  id: string;
  name?: string;
  pipeline: string;
  output?: string;
  disabled?: boolean;
  filter?: string;
  final?: boolean;
  clones?: Array<Record<string, string>>;
}

// The /routes endpoint returns routing-table wrapper objects, each with a nested routes array
interface RoutesTable {
  id: string;
  routes?: Route[];
}

export interface GroupData {
  inputs: Input[];
  pipelines: Pipeline[];
  outputs: Output[];
  routes: Route[];
}

export interface MetricResult {
  input?: string;
  output?: string;
  healthIn?: number;
  healthOut?: number;
  inBytes?: number;
  outBytes?: number;
  inEvents?: number;
  outEvents?: number;
  p99InEvents?: number;
  p99OutEvents?: number;
}

async function get<T>(url: string): Promise<T[]> {
  const res = await fetch(url);
  if (!res.ok) {
    let detail = '';
    try { detail = await res.text(); } catch { /* ignore */ }
    throw new Error(`${res.status} ${url}\n${detail}`);
  }
  const json = await res.json() as { items?: T[] };
  return json.items ?? [];
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = '';
    try { detail = await res.text(); } catch { /* ignore */ }
    throw new Error(`${res.status} ${url}\n${detail}`);
  }
  return res.json() as Promise<T>;
}

export async function fetchGroups(): Promise<Group[]> {
  return get<Group>(`${CRIBL_API_URL}/master/groups`);
}

export async function fetchGroupData(groupId: string): Promise<GroupData> {
  const base = `${CRIBL_API_URL}/m/${groupId}`;
  const [inputs, pipelines, outputs, routeTables] = await Promise.allSettled([
    get<Input>(`${base}/system/inputs`),
    get<Pipeline>(`${base}/pipelines`),
    get<Output>(`${base}/system/outputs`),
    get<RoutesTable>(`${base}/routes`),
  ]);

  const errors = [inputs, pipelines, outputs, routeTables]
    .filter(r => r.status === 'rejected')
    .map(r => (r as PromiseRejectedResult).reason as Error);

  if (errors.length > 0) {
    throw new Error(errors.map(e => e.message).join('\n\n'));
  }

  // Flatten routing-table wrappers → individual RouteConf entries
  const tables = (routeTables as PromiseFulfilledResult<RoutesTable[]>).value;
  const routes = tables.flatMap(t => t.routes ?? []);

  return {
    inputs: (inputs as PromiseFulfilledResult<Input[]>).value,
    pipelines: (pipelines as PromiseFulfilledResult<Pipeline[]>).value,
    outputs: (outputs as PromiseFulfilledResult<Output[]>).value,
    routes,
  };
}

function p99(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.floor(sorted.length * 0.99);
  return sorted[Math.min(idx, sorted.length - 1)];
}

export async function fetchMetrics(_groupId: string): Promise<MetricResult[]> {
  const url = `${CRIBL_API_URL}/system/metrics/query`;

  // Cumulative query for health + recent totals (last 5 min)
  const inputCumulative = {
    earliest: '-5m', latest: 'now',
    aggs: {
      aggregations: [
        'max("health.inputs").as("healthIn")',
        'sum("total.in_bytes").as("inBytes")',
        'sum("total.in_events").as("inEvents")',
      ],
      cumulative: true,
      splitBys: ['input'],
    },
  };
  const outputCumulative = {
    earliest: '-5m', latest: 'now',
    aggs: {
      aggregations: [
        'max("health.outputs").as("healthOut")',
        'sum("total.out_bytes").as("outBytes")',
        'sum("total.out_events").as("outEvents")',
      ],
      cumulative: true,
      splitBys: ['output'],
    },
  };

  // Bucketed query over last hour (60 × 1-min buckets) for P99 computation
  const inputBucketed = {
    earliest: '-1h', latest: 'now',
    aggs: {
      aggregations: ['sum("total.in_events").as("inEvents")'],
      timeWindowSeconds: 60,
      splitBys: ['input'],
    },
  };
  const outputBucketed = {
    earliest: '-1h', latest: 'now',
    aggs: {
      aggregations: ['sum("total.out_events").as("outEvents")'],
      timeWindowSeconds: 60,
      splitBys: ['output'],
    },
  };

  type BucketRow = { input?: string; output?: string; inEvents?: number; outEvents?: number };

  try {
    const [inCum, outCum, inBuck, outBuck] = await Promise.all([
      post<{ results: MetricResult[] }>(url, inputCumulative),
      post<{ results: MetricResult[] }>(url, outputCumulative),
      post<{ results: BucketRow[] }>(url, inputBucketed),
      post<{ results: BucketRow[] }>(url, outputBucketed),
    ]);

    // Accumulate per-input bucket values for P99
    const inputBuckets = new Map<string, number[]>();
    for (const row of inBuck.results ?? []) {
      if (!row.input) continue;
      const arr = inputBuckets.get(row.input) ?? [];
      arr.push(row.inEvents ?? 0);
      inputBuckets.set(row.input, arr);
    }
    const outputBuckets = new Map<string, number[]>();
    for (const row of outBuck.results ?? []) {
      if (!row.output) continue;
      const arr = outputBuckets.get(row.output) ?? [];
      arr.push(row.outEvents ?? 0);
      outputBuckets.set(row.output, arr);
    }

    const inResults: MetricResult[] = (inCum.results ?? []).map(r => ({
      ...r,
      p99InEvents: r.input ? p99(inputBuckets.get(r.input) ?? []) : undefined,
    }));
    const outResults: MetricResult[] = (outCum.results ?? []).map(r => ({
      ...r,
      p99OutEvents: r.output ? p99(outputBuckets.get(r.output) ?? []) : undefined,
    }));

    return [...inResults, ...outResults];
  } catch (e) {
    console.warn('[flow-map] metrics fetch failed:', e);
    return [];
  }
}
