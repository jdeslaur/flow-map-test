import React, { useRef, useState, useCallback, useEffect } from 'react';
import { Text, Spinner, EmptyState } from '@capra/core';
import type { GroupData, MetricResult, Pipeline, Output } from './api';

// ─── Layout constants ────────────────────────────────────────────────────────
const NODE_W = 220;
const NODE_H = 52;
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
  throughput?: number;   // events/s
}

interface Edge {
  fromId: string;
  toId: string;
  key: string;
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
    });
  });

  // ── Build edges ────────────────────────────────────────────────────────────
  const addEdge = (fromId: string, toId: string) => {
    const key = `${fromId}->${toId}`;
    if (!edgeSet.has(key) && nodes.some(n => n.id === fromId) && nodes.some(n => n.id === toId)) {
      edgeSet.add(key);
      edges.push({ fromId, toId, key });
    }
  };

  // Inputs that bypass routing go directly to their pipeline/output
  for (const inp of data.inputs) {
    if (inp.sendToRoutes === false) {
      if (inp.pipeline && pipelineSet.has(inp.pipeline)) {
        addEdge(`input:${inp.id}`, `pipeline:${inp.pipeline}`);
      }
      if (inp.output && outputSet.has(inp.output)) {
        // If also has a pipeline, edge is pipeline→output; otherwise input→output directly
        if (inp.pipeline && pipelineSet.has(inp.pipeline)) {
          addEdge(`pipeline:${inp.pipeline}`, `output:${inp.output}`);
        } else {
          addEdge(`input:${inp.id}`, `output:${inp.output}`);
        }
      }
    }
  }

  // Inputs with sendToRoutes (true or undefined) feed into every active route's pipeline
  const routedInputs = data.inputs.filter(inp => inp.sendToRoutes !== false);
  for (const route of data.routes) {
    if (route.disabled) continue;
    const pipeline = route.pipeline;
    if (!pipeline || !pipelineSet.has(pipeline)) continue;

    for (const inp of routedInputs) {
      addEdge(`input:${inp.id}`, `pipeline:${pipeline}`);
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
    if (kind === 'input') return 'var(--color-background-accent.subtle, #0f1f33)';
    if (kind === 'pipeline') return 'var(--color-background-highlight.subtle, #1a1030)';
    return 'var(--color-background-neutral.subtle, #131720)';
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

  return (
    <g transform={`translate(${node.x},${node.y})`} opacity={opacity}>
      <rect width={NODE_W} height={NODE_H} rx={6} fill={fill} stroke={stroke} strokeWidth={1.5} />
      <text
        x={NODE_W / 2}
        y={throughputLabel ? NODE_H / 2 - 7 : NODE_H / 2}
        dominantBaseline="middle"
        textAnchor="middle"
        fontSize={12}
        fontFamily="var(--font-family-mono, monospace)"
        fill="var(--color-foreground-primary, #e2e8f0)"
        style={{ userSelect: 'none' } as React.CSSProperties}
      >
        {node.label.length > 26 ? node.label.slice(0, 24) + '…' : node.label}
      </text>
      {throughputLabel && (
        <text
          x={NODE_W / 2}
          y={NODE_H / 2 + 9}
          dominantBaseline="middle"
          textAnchor="middle"
          fontSize={10}
          fill="var(--color-foreground-subtle, #94a3b8)"
          style={{ userSelect: 'none' } as React.CSSProperties}
        >
          {throughputLabel}
        </text>
      )}
    </g>
  );
}

// ─── Edge component ───────────────────────────────────────────────────────────
function FlowEdge({ from, to }: { from: NodePos; to: NodePos }) {
  const x1 = from.x + NODE_W;
  const y1 = from.y + NODE_H / 2;
  const x2 = to.x;
  const y2 = to.y + NODE_H / 2;
  const cx1 = x1 + COL_GAP * 0.4;
  const cx2 = x2 - COL_GAP * 0.4;

  return (
    <path
      d={`M${x1},${y1} C${cx1},${y1} ${cx2},${y2} ${x2},${y2}`}
      fill="none"
      stroke="var(--color-border-neutral-subtle, #1e293b)"
      strokeWidth={1.5}
      opacity={0.7}
    />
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
          return <FlowEdge key={edge.key} from={from} to={to} />;
        })}

        {nodes.map(node => <FlowNode key={node.id} node={node} />)}
      </svg>
    </div>
  );
}
