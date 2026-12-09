# Flow Map

Visualize your Cribl Stream config groups as an interactive directed graph — Sources → Pipelines → Destinations — with live health and throughput overlays.

## Summary

Flow Map is a Cribl app for understanding data flow topology in Cribl Stream. It helps operators see which sources feed which pipelines, how pipelines connect to destinations, what route filter conditions gate each connection, and where throughput or health issues exist at a glance.

## What This App Does

* **Primary purpose:** Interactive directed-graph visualization of a Stream config group's routing topology
* **Key capabilities:**
  * Renders Sources, Pipelines, and Destinations as a three-column node graph with pan and zoom
  * Shows route filter expressions as inline edge labels so conditional routing is visible
  * Overlays health status (green/amber/red node borders) and current throughput (eps) on each node
  * Shows P99 throughput (last 1 hour, 60 one-minute buckets) as an amber badge on sources and destinations
  * Suppresses edges from disabled sources to reduce visual noise
  * Groups config groups by type (Stream, Edge, Search, etc.) in the selector dropdown
* **Intended users:** Platform operators, data engineers, Cribl administrators
* **Works with:** Cribl Stream (distributed worker groups)

## When To Use This App

* Auditing which sources are routed through which pipelines and verifying filter conditions
* Identifying unhealthy or high-throughput sources and destinations quickly
* Onboarding new team members to an existing Stream topology
* Spot-checking that disabled sources have no active connections

## Before You Install

* Requires a Cribl Stream deployment with at least one configured worker group
* The app reads Stream config and system metrics — no write permissions are required
* Metrics data requires the Leader node to have recent worker telemetry available (last 5 min for health/throughput, last 1 hour for P99)

## Permissions

This app declares `policiesOnly` authorization. It requests read access to:

| Path | Purpose |
|---|---|
| `GET /master/groups` | List available config groups |
| `GET /m/:gid/system/inputs` | Fetch sources for the selected group |
| `GET /m/:gid/pipelines` | Fetch pipelines for the selected group |
| `GET /m/:gid/system/outputs` | Fetch destinations for the selected group |
| `GET /m/:gid/routes` | Fetch route table for the selected group |
| `POST /system/metrics/query` | Fetch health and throughput metrics |

## Support

File issues at https://github.com/jdeslaur/flow-map-test
