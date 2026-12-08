import { useEffect, useState } from 'react';
import {
  VerticalNavigation,
  PageHeader,
  Breadcrumb,
  Breadcrumbs,
  SelectField,
  Text,
  type Key,
} from '@capra/core';
import { HomeOutlined, Cog } from '@capra/icons';
import { fetchGroups, fetchGroupData, fetchMetrics } from './api';
import type { Group, GroupData, MetricResult } from './api';
import { FlowMap } from './FlowMap';

// Human-readable labels for each group type
const TYPE_LABELS: Record<string, string> = {
  stream: 'Stream',
  edge: 'Edge',
  search: 'Search',
  lake_access: 'Lake Access',
  local_search: 'Local Search',
  outpost: 'Outpost',
  stream_ai: 'Stream AI',
};

// Order sections appear in the dropdown
const TYPE_ORDER = ['stream', 'edge', 'search', 'lake_access', 'outpost', 'stream_ai', 'local_search'];

function buildSections(groups: Group[]) {
  const byType = new Map<string, Group[]>();
  for (const g of groups) {
    const t = g.type ?? 'stream';
    if (!byType.has(t)) byType.set(t, []);
    byType.get(t)!.push(g);
  }

  // Sort types by known order, unknown types appended alphabetically
  const known = TYPE_ORDER.filter(t => byType.has(t));
  const unknown = [...byType.keys()].filter(t => !TYPE_ORDER.includes(t)).sort();
  const orderedTypes = [...known, ...unknown];

  return orderedTypes.map(type => ({
    id: `section-${type}`,
    label: TYPE_LABELS[type] ?? type,
    children: byType.get(type)!.map(g => ({
      id: g.id,
      label: g.name ?? g.id,
    })),
  }));
}

export default function App() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [data, setData] = useState<GroupData | null>(null);
  const [metrics, setMetrics] = useState<MetricResult[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  useEffect(() => {
    fetchGroups()
      .then(setGroups)
      .catch(e => setGroupsError(String(e)));
  }, []);

  useEffect(() => {
    if (!selectedGroup || selectedType !== 'stream') return;

    setDataLoading(true);
    setDataError(null);
    let cancelled = false;
    Promise.all([
      fetchGroupData(selectedGroup),
      fetchMetrics(selectedGroup),
    ])
      .then(([d, m]) => { if (!cancelled) { setData(d); setMetrics(m); setDataLoading(false); } })
      .catch(e => { if (!cancelled) { setDataError(String(e)); setDataLoading(false); } });
    return () => { cancelled = true; };
  }, [selectedGroup, selectedType]);

  // Derived: when no stream group is selected, treat as empty
  const visibleData = selectedType === 'stream' ? data : null;
  const visibleMetrics = selectedType === 'stream' ? metrics : [];

  const sections = buildSections(groups);

  const handleGroupChange = (key: Key | null) => {
    if (key == null) {
      setSelectedGroup(null);
      setSelectedType(null);
      return;
    }
    const id = String(key);
    const group = groups.find(g => g.id === id);
    setSelectedGroup(id);
    setSelectedType(group?.type ?? 'stream');
  };

  return (
    <div className="app-shell">
      <VerticalNavigation aria-label="Flow Map navigation">
        <VerticalNavigation.ItemList>
          <VerticalNavigation.Item
            icon={<HomeOutlined />}
            label="Flow Map"
            isActive
          />
        </VerticalNavigation.ItemList>
        <VerticalNavigation.Footer>
          <VerticalNavigation.Item icon={<Cog />} label="Settings" />
        </VerticalNavigation.Footer>
      </VerticalNavigation>

      <main className="app-main">
        <PageHeader
          breadcrumbs={
            <Breadcrumbs>
              <Breadcrumb>Flow Map</Breadcrumb>
            </Breadcrumbs>
          }
          actions={
            groupsError ? (
              <Text variant="body-sm-normal">Failed to load groups</Text>
            ) : (
              <div className="group-selector">
                <SelectField
                  label="Config group"
                  placeholder="Select a group…"
                  items={sections}
                  canSearch
                  value={selectedGroup ?? undefined}
                  onChange={handleGroupChange}
                />
              </div>
            )
          }
        />

        <div className="overview-content">
          <div className="flow-map-grid-cell">
            <FlowMap
              data={visibleData}
              metrics={visibleMetrics}
              loading={dataLoading}
              error={dataError}
              groupType={selectedType}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
