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

export async function fetchMetrics(_groupId: string): Promise<MetricResult[]> {
  const url = `${CRIBL_API_URL}/system/metrics/query`;

  // Two separate queries: inputs split by input dim, outputs split by output dim.
  // Dotted aliases are not valid — use camelCase alias names instead.
  const inputQuery = {
    earliest: '-5m',
    latest: 'now',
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

  const outputQuery = {
    earliest: '-5m',
    latest: 'now',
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

  try {
    const [inResult, outResult] = await Promise.all([
      post<{ results: MetricResult[] }>(url, inputQuery),
      post<{ results: MetricResult[] }>(url, outputQuery),
    ]);
    return [...(inResult.results ?? []), ...(outResult.results ?? [])];
  } catch (e) {
    console.warn('[flow-map] metrics fetch failed:', e);
    return [];
  }
}
