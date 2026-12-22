/**
 * routing.js — Adaptive Weighted Dijkstra Engine
 *
 * Computes:
 *  - Optimal route based on mode (fastest / balanced / safest)
 *  - Dynamic edge penalties for Fog, Surge Risk, and Manual Blocks
 *  - Backup route (Plan C) by penalizing primary corridor edges
 *  - Nearest reachable Safe Shelter if destination is isolated
 */

window.FogRouter = (function () {
  function getNodeMap(data) {
    const map = {};
    data.nodes.forEach((n) => { map[n.id] = n; });
    return map;
  }

  function isEdgeBlocked(edge, state) {
    if (state.manualBlockedEdges.has(edge.id)) return true;
    if (state.roadBlock && edge.bridgeBlock) return true;
    return false;
  }

  function getEdgeMetrics(edge, state, mode, extraPenaltySet) {
    let time = edge.time;
    let risk = edge.baseRisk;
    let visibility = 100;

    if (state.fog && edge.fogZone) {
      time += edge.time * 0.85;     // severe slowdown in low visibility
      risk += 34;                   // high collision / hazard risk
      visibility = 28;
    }

    if (state.surge && edge.surgeZone) {
      time += edge.time * 0.55;     // heavy congestion
      risk += 24;
      visibility = Math.min(visibility, 72);
    }

    if (state.offline) {
      // Offline mode adds minor caution buffer for stale telemetry
      risk += 5;
      time += 0.4;
    }

    const w = window.FOG_DATA.modeWeights[mode] || window.FOG_DATA.modeWeights.balanced;
    let cost = time * w.time + edge.dist * w.dist + risk * w.risk;

    if (extraPenaltySet && extraPenaltySet.has(edge.id)) {
      cost *= 4.5; // discourage reusing primary edges when computing Plan C
    }

    return {
      cost,
      time,
      dist: edge.dist,
      risk: Math.min(100, risk),
      visibility
    };
  }

  function buildAdjacency(data, state, mode, extraPenaltySet) {
    const adj = {};
    data.nodes.forEach((n) => { adj[n.id] = []; });

    data.edges.forEach((edge) => {
      if (isEdgeBlocked(edge, state)) return;
      const metrics = getEdgeMetrics(edge, state, mode, extraPenaltySet);
      adj[edge.from].push({ to: edge.to, edge, metrics });
      adj[edge.to].push({ to: edge.from, edge, metrics });
    });

    return adj;
  }

  function runDijkstra(data, startId, endId, state, mode, extraPenaltySet) {
    if (!startId || !endId) return null;
    const adj = buildAdjacency(data, state, mode, extraPenaltySet);
    const distMap = {};
    const prev = {};
    const visited = new Set();

    data.nodes.forEach((n) => { distMap[n.id] = Infinity; });
    distMap[startId] = 0;

    while (true) {
      let current = null;
      let best = Infinity;
      for (const n of data.nodes) {
        if (!visited.has(n.id) && distMap[n.id] < best) {
          best = distMap[n.id];
          current = n.id;
        }
      }
      if (current === null || current === endId) break;
      visited.add(current);

      for (const neighbor of adj[current]) {
        if (visited.has(neighbor.to)) continue;
        const alt = distMap[current] + neighbor.metrics.cost;
        if (alt < distMap[neighbor.to]) {
          distMap[neighbor.to] = alt;
          prev[neighbor.to] = { node: current, edge: neighbor.edge, metrics: neighbor.metrics };
        }
      }
    }

    if (distMap[endId] === Infinity) return null;

    // Reconstruct path
    const nodeIds = [];
    const edgeIds = [];
    const segments = [];
    let totalDist = 0;
    let totalTime = 0;
    let riskSum = 0;
    let minVisibility = 100;
    let fogHits = 0;
    let surgeHits = 0;

    let step = endId;
    while (step !== startId) {
      nodeIds.unshift(step);
      const info = prev[step];
      if (!info) return null;
      edgeIds.unshift(info.edge.id);
      segments.unshift({
        from: info.node,
        to: step,
        edge: info.edge,
        metrics: info.metrics
      });
      totalDist += info.metrics.dist;
      totalTime += info.metrics.time;
      riskSum += info.metrics.risk;
      minVisibility = Math.min(minVisibility, info.metrics.visibility);
      if (state.fog && info.edge.fogZone) fogHits += 1;
      if (state.surge && info.edge.surgeZone) surgeHits += 1;
      step = info.node;
    }
    nodeIds.unshift(startId);

    const avgRisk = edgeIds.length ? Math.round(riskSum / edgeIds.length) : 0;

    return {
      nodeIds,
      edgeIds,
      segments,
      totalDist: Number(totalDist.toFixed(1)),
      totalTime: Number(totalTime.toFixed(1)),
      avgRisk,
      visibility: Math.round(minVisibility),
      fogHits,
      surgeHits,
      cost: Number(distMap[endId].toFixed(2))
    };
  }

  function findBackupRoute(data, startId, endId, state, mode, primaryRoute) {
    if (!primaryRoute || primaryRoute.edgeIds.length === 0) return null;
    const penaltySet = new Set(primaryRoute.edgeIds);
    const candidate = runDijkstra(data, startId, endId, state, mode, penaltySet);
    if (!candidate) return null;
    const same =
      candidate.nodeIds.length === primaryRoute.nodeIds.length &&
      candidate.nodeIds.every((id, idx) => id === primaryRoute.nodeIds[idx]);
    return same ? null : candidate;
  }

  function findNearestShelter(data, startId, state, mode) {
    const shelters = data.nodes.filter((n) => n.type === "shelter" && n.id !== startId);
    let bestShelter = null;
    let bestRoute = null;

    shelters.forEach((s) => {
      const r = runDijkstra(data, startId, s.id, state, mode);
      if (r && (!bestRoute || r.cost < bestRoute.cost)) {
        bestRoute = r;
        bestShelter = s;
      }
    });

    return bestShelter ? { shelter: bestShelter, route: bestRoute } : null;
  }

  function formatPath(nodeIds, nodeMap, useShort) {
    return nodeIds.map((id) => (useShort ? nodeMap[id].short : nodeMap[id].label)).join(" → ");
  }

  function buildDecisionReason({ baseline, current, state, mode, changed, shelterFallback }) {
    if (!current && shelterFallback) {
      return `Destination is completely isolated by active roadblocks! Fallback activated: rerouted to nearest safe shelter (${shelterFallback.shelter.label}).`;
    }
    if (!current) {
      return "All routes from the selected origin are currently blocked. Reopen at least one corridor or pick a new destination.";
    }

    const activeTwists = [];
    if (state.fog) activeTwists.push("Dense Fog");
    if (state.roadBlock) activeTwists.push("Bridge/Tunnel closure");
    if (state.surge) activeTwists.push("Old Market surge");
    if (state.offline) activeTwists.push("Offline fallback");
    if (state.manualBlockedEdges.size > 0) {
      activeTwists.push(`${state.manualBlockedEdges.size} manual block${state.manualBlockedEdges.size > 1 ? "s" : ""}`);
    }

    if (activeTwists.length === 0) {
      return `Clear conditions. Using "${mode}" priority to optimize speed, distance, and inherent road safety.`;
    }

    if (!changed) {
      return `Active challenge (${activeTwists.join(", ")}), but your current corridor remains the strongest option under "${mode}" mode (risk: ${current.avgRisk}/100, visibility: ${current.visibility}%).`;
    }

    const timeDiff = Number((current.totalTime - baseline.totalTime).toFixed(1));
    const distDiff = Number((current.totalDist - baseline.totalDist).toFixed(1));
    const timeText = timeDiff >= 0 ? `+${timeDiff} min` : `${timeDiff} min`;
    const distText = distDiff >= 0 ? `+${distDiff} km` : `${distDiff} km`;

    return `Pivot triggered by ${activeTwists.join(", ")}. Engine shifted away from vulnerable segments to protect safety & reliability (trade-off: ${distText}, ${timeText}, risk ${current.avgRisk}/100).`;
  }

  return {
    getNodeMap,
    isEdgeBlocked,
    runDijkstra,
    findBackupRoute,
    findNearestShelter,
    formatPath,
    buildDecisionReason
  };
})();
