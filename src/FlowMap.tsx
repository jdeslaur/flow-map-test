import React, { useRef, useState, useCallback, useEffect } from 'react';
import { Text, Spinner, EmptyState } from '@capra/core';
import type { GroupData, MetricResult, Pipeline, Output } from './api';

// ─── Layout constants ────────────────────────────────────────────────────────
const NODE_W = 220;
const NODE_H = 64;   // taller to fit label + throughput + p99
const NODE_GAP = 12;
const COL_GAP = 160;
const COL_PADDING_TOP = 40;

// ─── Types ───────────────────────────────────────────────────────────────────
interface NodePos {
  id: string;
  x: number;
  y: number;
  label: string;
  kind: 'input' | 'pipeline' | 'output';
  disabled?: boolean;
  health?: number;       // 0–1 from health.inputs / health.outputs
  throughput?: number;   // current events/s
  p99?: number;          // P99 events/s over last hour
}

interface Edge {
  fromId: string;
  toId: string;
  key: string;
  // Non-trivial filter expressions for this connection; empty = unconditional/catch-all
  filters: string[];
}

function colX(col: number) {
  return col * (NODE_W + COL_GAP);
}

function nodeY(index: number) {
  return COL_PADDING_TOP + index * (NODE_H + NODE_GAP);
}

function buildGraph(
  data: GroupData,
  metrics: MetricResult[],
): { nodes: NodePos[]; edges: Edge[]; svgW: number; svgH: number } {
  const nodes: NodePos[] = [];
  const edges: Edge[] = [];
  const edgeSet = new Set<string>();

  // Index metrics by input id and output id
  const metricsByInput = new Map<string, MetricResult>();
  const metricsByOutput = new Map<string, MetricResult>();
  for (const m of metrics) {
    if (m.input) metricsByInput.set(m.input, m);
    if (m.output) metricsByOutput.set(m.output, m);
  }

  const pipelineSet = new Set(data.pipelines.map(p => p.id));
  const outputSet = new Set(data.outputs.map(o => o.id));

  // ── Determine which pipelines/outputs are actually referenced ──────────────
  const usedPipelines = new Set<string>();
  const usedOutputs = new Set<string>();

  // From routes
  for (const route of data.routes) {
    if (route.disabled) continue;
    if (route.pipeline && pipelineSet.has(route.pipeline)) usedPipelines.add(route.pipeline);
    if (route.output && outputSet.has(route.output)) usedOutputs.add(route.output);
  }
  // From inputs that bypass routes
  for (const inp of data.inputs) {
    if (inp.sendToRoutes === false) {
      if (inp.pipeline && pipelineSet.has(inp.pipeline)) usedPipelines.add(inp.pipeline);
      if (inp.output && outputSet.has(inp.output)) usedOutputs.add(inp.output);
    }
  }

  // Fall back to showing everything if nothing is wired up yet
  const pipelinesToShow: Pipeline[] = usedPipelines.size > 0
    ? data.pipelines.filter(p => usedPipelines.has(p.id))
    : data.pipelines;
  const outputsToShow: Output[] = usedOutputs.size > 0
    ? data.outputs.filter(o => usedOutputs.has(o.id))
    : data.outputs;

  // ── Build node positions ───────────────────────────────────────────────────
  data.inputs.forEach((inp, i) => {
    const m = metricsByInput.get(inp.id);
    nodes.push({
      id: `input:${inp.id}`,
      x: colX(0),
      y: nodeY(i),
      label: inp.id,
      kind: 'input',
      disabled: inp.disabled,
      health: m?.healthIn,
      throughput: m?.inEvents,
      p99: m?.p99InEvents,
    });
  });

  pipelinesToShow.forEach((pl, i) => {
    nodes.push({
      id: `pipeline:${pl.id}`,
      x: colX(1),
      y: nodeY(i),
      label: pl.id,
      kind: 'pipeline',
    });
  });

  outputsToShow.forEach((out, i) => {
    const m = metricsByOutput.get(out.id);
    nodes.push({
      id: `output:${out.id}`,
      x: colX(2),
      y: nodeY(i),
      label: out.id,
      kind: 'output',
      disabled: out.disabled,
      health: m?.healthOut,
      throughput: m?.outEvents,
      p99: m?.p99OutEvents,
    });
  });

  // ── Build edges ────────────────────────────────────────────────────────────
  // Tracks accumulated filter labels per edge key so we can merge them.
  const edgeFilters = new Map<string, string[]>();

  const isCatchAll = (f: string | undefined) =>
    !f || f.trim() === 'true' || f.trim() === '';

  const addEdge = (fromId: string, toId: string, filter?: string) => {
    const key = `${fromId}->${toId}`;
    if (!nodes.some(n => n.id === fromId) || !nodes.some(n => n.id === toId)) return;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      edgeFilters.set(key, []);
      edges.push({ fromId, toId, key, filters: edgeFilters.get(key)! });
    }
    if (filter && !isCatchAll(filter)) {
      const existing = edgeFilters.get(key)!;
      if (!existing.includes(filter)) existing.push(filter);
    }
  };

  // Inputs that bypass routing go directly to their pipeline/output (never disabled-gated)
  for (const inp of data.inputs) {
    if (inp.disabled) continue; // disabled source → no edges
    if (inp.sendToRoutes === false) {
      if (inp.pipeline && pipelineSet.has(inp.pipeline)) {
        addEdge(`input:${inp.id}`, `pipeline:${inp.pipeline}`);
      }
      if (inp.output && outputSet.has(inp.output)) {
        if (inp.pipeline && pipelineSet.has(inp.pipeline)) {
          addEdge(`pipeline:${inp.pipeline}`, `output:${inp.output}`);
        } else {
          addEdge(`input:${inp.id}`, `output:${inp.output}`);
        }
      }
    }
  }

  // Active (non-disabled) routed inputs feed into each active route's pipeline,
  // carrying the route's filter expression as an edge label when it's non-trivial.
  const routedInputs = data.inputs.filter(inp => inp.sendToRoutes !== false && !inp.disabled);
  for (const route of data.routes) {
    if (route.disabled) continue;
    const pipeline = route.pipeline;
    if (!pipeline || !pipelineSet.has(pipeline)) continue;

    for (const inp of routedInputs) {
      addEdge(`input:${inp.id}`, `pipeline:${pipeline}`, route.filter);
    }

    if (route.output && outputSet.has(route.output)) {
      addEdge(`pipeline:${pipeline}`, `output:${route.output}`);
    }
  }

  const maxNodes = Math.max(data.inputs.length, pipelinesToShow.length, outputsToShow.length, 1);
  const svgH = COL_PADDING_TOP * 2 + maxNodes * (NODE_H + NODE_GAP);
  const svgW = colX(2) + NODE_W + COL_GAP;

  return { nodes, edges, svgH, svgW };
}

// ─── Health colour ────────────────────────────────────────────────────────────
// health: 0 = error/unknown, 1 = healthy — use accent blue for healthy, danger for unhealthy
function healthStroke(health: number | undefined): string {
  if (health === undefined) return 'var(--color-border-neutral-default, #334155)';
  if (health >= 1) return 'var(--color-border-success-default, #5bb88b)';
  if (health > 0) return 'var(--color-border-warning-default, #e9c163)';
  return 'var(--color-border-danger-default, #e5484d)';
}

function healthFill(health: number | undefined, kind: NodePos['kind']): string {
  if (health === undefined) {
    // Dots are invalid in CSS custom property names — use correct token var names
    if (kind === 'input') return 'var(--color-background-accent-subtle, #0f1f33)';
    if (kind === 'pipeline') return 'var(--color-background-highlight-subtle, #1a1030)';
    return 'var(--color-background-neutral-subtle, #131720)';
  }
  if (health >= 1) return 'var(--color-background-success-subtle, #0d2318)';
  if (health > 0) return 'var(--color-background-warning-subtle, #1f1a08)';
  return 'var(--color-background-danger-subtle, #200d0d)';
}

function fmtThroughput(n: number | undefined): string {
  if (n === undefined) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M eps`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K eps`;
  return `${Math.round(n)} eps`;
}

// ─── Node component ───────────────────────────────────────────────────────────
function FlowNode({ node }: { node: NodePos }) {
  const stroke = healthStroke(node.health);
  const fill = healthFill(node.health, node.kind);
  const opacity = node.disabled ? 0.4 : 1;
  const throughputLabel = fmtThroughput(node.throughput);
  const p99Label = node.p99 !== undefined ? `p99 ${fmtThroughput(node.p99)}` : '';

  // Vertical layout: label centered, then throughput, then p99 badge
  const hasMetrics = throughputLabel || p99Label;
  const labelY = hasMetrics ? 14 : NODE_H / 2;

  return (
    <g transform={`translate(${node.x},${node.y})`} opacity={opacity}>
      <rect width={NODE_W} height={NODE_H} rx={6} fill={fill} stroke={stroke} strokeWidth={1.5} />

      {/* Source/destination ID */}
      <text
        x={NODE_W / 2}
        y={labelY}
        dominantBaseline="middle"
        textAnchor="middle"
        fontSize={12}
        fontFamily="var(--font-family-mono, monospace)"
        fill="var(--color-foreground-primary, #e2e8f0)"
        style={{ userSelect: 'none' } as React.CSSProperties}
      >
        {node.label.length > 26 ? node.label.slice(0, 24) + '…' : node.label}
      </text>

      {/* Current throughput */}
      {throughputLabel && (
        <text
          x={NODE_W / 2}
          y={labelY + 16}
          dominantBaseline="middle"
          textAnchor="middle"
          fontSize={10}
          fill="var(--color-foreground-subtle, #94a3b8)"
          style={{ userSelect: 'none' } as React.CSSProperties}
        >
          {throughputLabel}
        </text>
      )}

      {/* P99 throughput badge */}
      {p99Label && (() => {
        const badgeW = p99Label.length * 6 + 10;
        return (
          <g transform={`translate(${NODE_W / 2 - badgeW / 2}, ${labelY + 28})`}>
            <rect
              width={badgeW} height={13} rx={3}
              fill="var(--color-background-warning-subtle, #1f1a08)"
              stroke="var(--color-border-warning-default, #e9c163)"
              strokeWidth={0.75}
            />
            <text
              x={badgeW / 2} y={6.5}
              dominantBaseline="middle" textAnchor="middle"
              fontSize={9}
              fontFamily="var(--font-family-mono, monospace)"
              fill="var(--color-foreground-warning, #e9c163)"
              style={{ userSelect: 'none' } as React.CSSProperties}
            >
              {p99Label}
            </text>
          </g>
        );
      })()}
    </g>
  );
}

// ─── Edge component ───────────────────────────────────────────────────────────
const PILL_H = 14;
const PILL_CHAR_W = 6.2; // approximate monospace char width at font-size 10
const PILL_PAD_X = 5;

function FlowEdge({ from, to, filters }: { from: NodePos; to: NodePos; filters: string[] }) {
  const x1 = from.x + NODE_W;
  const y1 = from.y + NODE_H / 2;
  const x2 = to.x;
  const y2 = to.y + NODE_H / 2;
  const cx1 = x1 + COL_GAP * 0.4;
  const cx2 = x2 - COL_GAP * 0.4;

  // Bezier midpoint at t=0.5
  const mx = (x1 + 3 * cx1 + 3 * cx2 + x2) / 8;
  const my = (y1 + y2) / 2;

  return (
    <g>
      <path
        d={`M${x1},${y1} C${cx1},${y1} ${cx2},${y2} ${x2},${y2}`}
        fill="none"
        stroke="var(--color-border-neutral-subtle, #1e293b)"
        strokeWidth={1.5}
        opacity={0.7}
      />
      {filters.map((f, i) => {
        const label = f.length > 32 ? f.slice(0, 30) + '…' : f;
        const pillW = label.length * PILL_CHAR_W + PILL_PAD_X * 2;
        const offsetY = my + i * (PILL_H + 3) - (filters.length - 1) * (PILL_H + 3) / 2;
        return (
          <g key={f} transform={`translate(${mx - pillW / 2}, ${offsetY - PILL_H / 2})`}>
            <rect
              width={pillW} height={PILL_H} rx={3}
              fill="var(--color-background-surface, #1e293b)"
              stroke="var(--color-border-neutral-default, #334155)"
              strokeWidth={0.75}
            />
            <text
              x={pillW / 2} y={PILL_H / 2}
              dominantBaseline="middle" textAnchor="middle"
              fontSize={9}
              fontFamily="var(--font-family-mono, monospace)"
              fill="var(--color-foreground-subtle, #94a3b8)"
              style={{ userSelect: 'none' } as React.CSSProperties}
            >
              {label}
            </text>
          </g>
        );
      })}
    </g>
  );
}

// ─── Column header ────────────────────────────────────────────────────────────
function ColHeader({ label, x }: { label: string; x: number }) {
  return (
    <text
      x={x + NODE_W / 2}
      y={18}
      dominantBaseline="middle"
      textAnchor="middle"
      fontSize={10}
      fontWeight={700}
      fill="var(--color-foreground-subtle, #94a3b8)"
      style={{ userSelect: 'none', textTransform: 'uppercase', letterSpacing: '0.08em' } as React.CSSProperties}
    >
      {label}
    </text>
  );
}

// ─── Type labels for the "not yet supported" state ───────────────────────────
const TYPE_DISPLAY: Record<string, string> = {
  edge: 'Edge',
  search: 'Search',
  lake_access: 'Lake Access',
  local_search: 'Local Search',
  outpost: 'Outpost',
  stream_ai: 'Stream AI',
};

// ─── Main FlowMap canvas ──────────────────────────────────────────────────────
interface FlowMapProps {
  data: GroupData | null;
  metrics: MetricResult[];
  loading: boolean;
  error: string | null;
  groupType: string | null;
}

export function FlowMap({ data, metrics, loading, error, groupType }: FlowMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [transform, setTransform] = useState({ x: 24, y: 24, scale: 1 });
  const dragRef = useRef<{ startX: number; startY: number; tx: number; ty: number } | null>(null);

  const onWheel = useCallback((e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    setTransform(t => ({ ...t, scale: Math.min(2, Math.max(0.2, t.scale * factor)) }));
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [onWheel]);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, tx: transform.x, ty: transform.y };
  }, [transform]);

  const onMouseMove = useCallback((e: React.MouseEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setTransform(t => ({ ...t, x: dragRef.current!.tx + dx, y: dragRef.current!.ty + dy }));
  }, []);

  const onMouseUp = useCallback(() => { dragRef.current = null; }, []);

  if (loading) {
    return (
      <div className="flow-map-state">
        <Spinner />
        <Text>Loading flow data…</Text>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flow-map-state">
        <EmptyState title="Failed to load flow data" description={error} />
      </div>
    );
  }

  if (!data && groupType && groupType !== 'stream') {
    const label = TYPE_DISPLAY[groupType] ?? groupType;
    return (
      <div className="flow-map-state">
        <EmptyState
          title={`${label} groups coming soon`}
          description={`Flow map visualization for ${label} groups is not yet supported. Select a Stream group to get started.`}
        />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flow-map-state">
        <EmptyState
          title="Select a config group"
          description="Choose a config group from the dropdown above to visualize its flow."
        />
      </div>
    );
  }

  if (data.inputs.length === 0 && data.pipelines.length === 0) {
    return (
      <div className="flow-map-state">
        <EmptyState
          title="No data"
          description="This config group has no inputs or pipelines configured."
        />
      </div>
    );
  }

  const { nodes, edges, svgW, svgH } = buildGraph(data, metrics);
  const nodeMap = new Map(nodes.map(n => [n.id, n]));

  return (
    <div
      ref={containerRef}
      className="flow-map-canvas"
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseUp}
    >
      <svg
        width={svgW}
        height={svgH}
        style={{
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
          transformOrigin: '0 0',
          overflow: 'visible',
        }}
      >
        <ColHeader label="Sources" x={colX(0)} />
        <ColHeader label="Pipelines" x={colX(1)} />
        <ColHeader label="Destinations" x={colX(2)} />

        {edges.map(edge => {
          const from = nodeMap.get(edge.fromId);
          const to = nodeMap.get(edge.toId);
          if (!from || !to) return null;
          return <FlowEdge key={edge.key} from={from} to={to} filters={edge.filters} />;
        })}

        {nodes.map(node => <FlowNode key={node.id} node={node} />)}
      </svg>
    </div>
  );
}
