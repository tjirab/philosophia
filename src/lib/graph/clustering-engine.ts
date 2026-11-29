import {
  ClusterComputationResult,
  ClusterDescriptor,
  ClusteringConfig,
  Concept,
  CULTURAL_SPHERE_METAS,
  CulturalSphere,
  DOMAINS,
  DomainId,
  Era,
  KMeansDimension,
  Philosopher,
  VisualLink,
  VisualNode,
} from '../types';

const TIMELINE_START_YEAR = -650;
const TIMELINE_END_YEAR = 2020;
const TIMELINE_SPAN = TIMELINE_END_YEAR - TIMELINE_START_YEAR;

const DOMAIN_IDS: DomainId[] = ['philosophy', 'psychology', 'sociology'];
const SPHERE_IDS: CulturalSphere[] = CULTURAL_SPHERE_METAS.map((s) => s.id);
const EDGE_TYPES = ['INFLUENCED', 'DEVELOPED', 'CRITIQUED', 'SYNTHESIZED'] as const;

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

/** Classical cartographic palette for algorithmic K-Means clusters (light & dark pairs). */
const KMEANS_PALETTE: Array<{ color: string; colorDark: string }> = [
  { color: '#2563eb', colorDark: '#60a5fa' }, // Cobalt
  { color: '#0d9488', colorDark: '#2dd4bf' }, // Verdigris Teal
  { color: '#b45309', colorDark: '#fbbf24' }, // Burnished Gold
  { color: '#9333ea', colorDark: '#c084fc' }, // Tyrian Purple
  { color: '#dc2626', colorDark: '#f87171' }, // Vermilion
  { color: '#059669', colorDark: '#34d399' }, // Emerald
  { color: '#ea580c', colorDark: '#fb923c' }, // Terracotta
  { color: '#4f46e5', colorDark: '#818cf8' }, // Indigo
  { color: '#db2777', colorDark: '#f472b6' }, // Rose Madder
  { color: '#0284c7', colorDark: '#38bdf8' }, // Cerulean
  { color: '#65a30d', colorDark: '#a3e635' }, // Olive
  { color: '#7c3aed', colorDark: '#a78bfa' }, // Amethyst
];

export function formatYearShort(year: number): string {
  if (year < 0) return `${Math.abs(Math.round(year))} BCE`;
  return `${Math.round(year)} CE`;
}

/** Deterministic 32-bit FNV-1a string hash. */
function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic PRNG (Mulberry32) so K-Means++ initialization is reproducible. */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getEndpointId(endpoint: string | VisualNode): string {
  return typeof endpoint === 'object' ? endpoint.id : endpoint;
}

function getThinkerSphere(node: VisualNode): CulturalSphere {
  const phil = node.data as Philosopher | undefined;
  return node.culturalSphere || phil?.culturalSphere || 'western';
}

function getThinkerDomains(node: VisualNode): DomainId[] {
  if (node.domains && node.domains.length > 0) return node.domains;
  const phil = node.data as Philosopher | undefined;
  if (phil?.domains && phil.domains.length > 0) return phil.domains;
  return ['philosophy'];
}

function getThinkerPrimaryDomain(node: VisualNode): DomainId {
  const phil = node.data as Philosopher | undefined;
  return node.primaryDomain || phil?.primaryDomain || getThinkerDomains(node)[0] || 'philosophy';
}

function getThinkerYear(node: VisualNode): number {
  if (typeof node.year === 'number' && Number.isFinite(node.year)) return node.year;
  const phil = node.data as Philosopher | undefined;
  return typeof phil?.birthYear === 'number' ? phil.birthYear : 1500;
}

function squaredDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return sum;
}

/**
 * Computes structural landmark proximity + dialectical edge-type profile
 * for each philosopher node, returning L2-normalized feature vectors.
 */
function computeNetworkFeatures(
  philosophers: VisualNode[],
  links: VisualLink[]
): Map<string, number[]> {
  const philIds = new Set(philosophers.map((p) => p.id));
  const adjacency = new Map<string, Set<string>>();
  const edgeProfile = new Map<string, [number, number, number, number]>();

  for (const p of philosophers) {
    adjacency.set(p.id, new Set());
    edgeProfile.set(p.id, [0, 0, 0, 0]);
  }

  for (const l of links) {
    const src = getEndpointId(l.source);
    const tgt = getEndpointId(l.target);
    if (!philIds.has(src) || !philIds.has(tgt) || src === tgt) continue;
    adjacency.get(src)!.add(tgt);
    adjacency.get(tgt)!.add(src);

    const typeIdx = EDGE_TYPES.indexOf((l.type || 'INFLUENCED') as typeof EDGE_TYPES[number]);
    const idx = typeIdx >= 0 ? typeIdx : 0;
    edgeProfile.get(src)![idx] += 1;
    edgeProfile.get(tgt)![idx] += 1;
  }

  // Pick up to 8 highest-degree thinkers as deterministic structural anchors
  const landmarkCount = Math.min(8, philosophers.length);
  const landmarks = [...philosophers]
    .sort((a, b) => {
      const degDiff = (adjacency.get(b.id)?.size || 0) - (adjacency.get(a.id)?.size || 0);
      if (degDiff !== 0) return degDiff;
      const impDiff = (b.importanceScore || 0) - (a.importanceScore || 0);
      if (impDiff !== 0) return impDiff;
      return a.id.localeCompare(b.id);
    })
    .slice(0, landmarkCount)
    .map((p) => p.id);

  // Compute BFS hop proximity from each landmark
  const proximityByNode = new Map<string, number[]>();
  for (const p of philosophers) {
    proximityByNode.set(p.id, new Array(landmarks.length).fill(0));
  }

  landmarks.forEach((landmarkId, lIdx) => {
    const dist = new Map<string, number>([[landmarkId, 0]]);
    const queue: string[] = [landmarkId];
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      const curDist = dist.get(cur)!;
      if (curDist >= 5) continue;
      for (const next of adjacency.get(cur) || []) {
        if (!dist.has(next)) {
          dist.set(next, curDist + 1);
          queue.push(next);
        }
      }
    }
    for (const [nodeId, d] of dist.entries()) {
      const vec = proximityByNode.get(nodeId);
      if (vec) vec[lIdx] = 1 / (1 + d);
    }
  });

  const result = new Map<string, number[]>();
  for (const p of philosophers) {
    const prox = proximityByNode.get(p.id) || [];
    const prof = edgeProfile.get(p.id) || [0, 0, 0, 0];
    const totalEdges = prof[0] + prof[1] + prof[2] + prof[3];
    const normProf = totalEdges > 0 ? prof.map((c) => c / totalEdges) : [0, 0, 0, 0];
    const combined = [...prox, ...normProf];
    const norm = Math.sqrt(combined.reduce((acc, v) => acc + v * v, 0));
    result.set(
      p.id,
      norm > 0 ? combined.map((v) => v / norm) : combined
    );
  }
  return result;
}

/**
 * Builds balanced, standardized feature vectors for K-Means++ across selected dimensions.
 * Each active dimension contributes roughly unit-scale variance so multi-hot categories
 * do not overpower scalar features like birth year.
 */
export function buildThinkerFeatureVectors(
  philosophers: VisualNode[],
  links: VisualLink[],
  dimensions: KMeansDimension[]
): Map<string, number[]> {
  const activeDims: KMeansDimension[] =
    dimensions.length > 0 ? dimensions : ['domain', 'region', 'time'];
  const networkMap = activeDims.includes('network')
    ? computeNetworkFeatures(philosophers, links)
    : null;

  const vectors = new Map<string, number[]>();
  const categoryScale = 1 / Math.SQRT2; // Pairwise distance between distinct categories = 1.0

  for (const p of philosophers) {
    const vec: number[] = [];

    if (activeDims.includes('domain')) {
      const pDomains = getThinkerDomains(p);
      const scale = 1 / Math.sqrt(Math.max(1, pDomains.length) * 2);
      for (const d of DOMAIN_IDS) {
        vec.push(pDomains.includes(d) ? scale : 0);
      }
    }

    if (activeDims.includes('region')) {
      const sphere = getThinkerSphere(p);
      for (const s of SPHERE_IDS) {
        vec.push(sphere === s ? categoryScale : 0);
      }
    }

    if (activeDims.includes('time')) {
      const normYear = Math.max(
        0,
        Math.min(1, (getThinkerYear(p) - TIMELINE_START_YEAR) / TIMELINE_SPAN)
      );
      vec.push(normYear * 1.4);
    }

    if (activeDims.includes('network') && networkMap) {
      const netVec = networkMap.get(p.id) || [];
      for (const v of netVec) {
        vec.push(v);
      }
    }

    vectors.set(p.id, vec);
  }

  return vectors;
}

export interface KMeansItem {
  id: string;
  vector: number[];
}

export interface KMeansOutput {
  assignments: Map<string, number>;
  centroids: number[][];
  iterations: number;
}

/**
 * Deterministic K-Means++ clustering over numeric feature vectors.
 * Handles edge cases (k > N, empty clusters, identical points) safely.
 */
export function runKMeansPlusPlus(
  items: KMeansItem[],
  requestedK: number,
  seed = 42,
  maxIterations = 50
): KMeansOutput {
  const n = items.length;
  const assignments = new Map<string, number>();
  if (n === 0) {
    return { assignments, centroids: [], iterations: 0 };
  }

  const k = Math.max(1, Math.min(requestedK, n));
  const dims = items[0].vector.length;
  const rng = createSeededRng(seed);

  // Compute global mean to pick deterministic starting medoid closest to center
  const globalMean = new Array(dims).fill(0);
  for (const item of items) {
    for (let d = 0; d < dims; d++) globalMean[d] += item.vector[d];
  }
  for (let d = 0; d < dims; d++) globalMean[d] /= n;

  let firstIdx = 0;
  let bestCenterDist = Infinity;
  for (let i = 0; i < n; i++) {
    const dist = squaredDistance(items[i].vector, globalMean);
    if (dist < bestCenterDist) {
      bestCenterDist = dist;
      firstIdx = i;
    }
  }

  const centroids: number[][] = [[...items[firstIdx].vector]];
  const minDistSq = new Array(n).fill(Infinity);

  // K-Means++ probabilistic seeding (D^2 weighting)
  for (let c = 1; c < k; c++) {
    let totalWeight = 0;
    const latestCentroid = centroids[c - 1];
    for (let i = 0; i < n; i++) {
      const dSq = squaredDistance(items[i].vector, latestCentroid);
      if (dSq < minDistSq[i]) minDistSq[i] = dSq;
      totalWeight += minDistSq[i];
    }

    if (totalWeight <= 1e-12) {
      // Remaining points are identical to existing centroids; pick next distinct index
      centroids.push([...items[c % n].vector]);
      continue;
    }

    let threshold = rng() * totalWeight;
    let chosenIdx = n - 1;
    for (let i = 0; i < n; i++) {
      threshold -= minDistSq[i];
      if (threshold <= 0) {
        chosenIdx = i;
        break;
      }
    }
    centroids.push([...items[chosenIdx].vector]);
  }

  const clusterIdx = new Array(n).fill(0);
  let iterations = 0;

  for (let iter = 0; iter < maxIterations; iter++) {
    iterations = iter + 1;
    let changed = false;

    // Assignment step
    for (let i = 0; i < n; i++) {
      let bestC = 0;
      let bestDist = Infinity;
      for (let c = 0; c < k; c++) {
        const dSq = squaredDistance(items[i].vector, centroids[c]);
        if (dSq < bestDist) {
          bestDist = dSq;
          bestC = c;
        }
      }
      if (clusterIdx[i] !== bestC) {
        clusterIdx[i] = bestC;
        changed = true;
      }
    }

    if (!changed && iter > 0) {
      break;
    }

    // Update step
    const sums = Array.from({ length: k }, () => new Array(dims).fill(0));
    const counts = new Array(k).fill(0);
    for (let i = 0; i < n; i++) {
      const c = clusterIdx[i];
      counts[c]++;
      for (let d = 0; d < dims; d++) {
        sums[c][d] += items[i].vector[d];
      }
    }

    for (let c = 0; c < k; c++) {
      if (counts[c] > 0) {
        for (let d = 0; d < dims; d++) {
          centroids[c][d] = sums[c][d] / counts[c];
        }
      } else {
        // Recover empty cluster using the point farthest from its assigned centroid
        let farthestIdx = 0;
        let maxDist = -1;
        for (let i = 0; i < n; i++) {
          const dSq = squaredDistance(items[i].vector, centroids[clusterIdx[i]]);
          if (dSq > maxDist) {
            maxDist = dSq;
            farthestIdx = i;
          }
        }
        centroids[c] = [...items[farthestIdx].vector];
        clusterIdx[farthestIdx] = c;
      }
    }
  }

  for (let i = 0; i < n; i++) {
    assignments.set(items[i].id, clusterIdx[i]);
  }

  return { assignments, centroids, iterations };
}

function computeClusterStats(members: VisualNode[]): {
  yearRange?: [number, number];
  medianYear: number;
  dominantDomain?: DomainId;
  dominantSphere?: CulturalSphere;
  topThinkerName?: string;
} {
  const phils = members.filter((m) => m.type === 'philosopher');
  const source = phils.length > 0 ? phils : members;
  if (source.length === 0) {
    return { medianYear: 1500 };
  }

  const years = source.map(getThinkerYear).sort((a, b) => a - b);
  const yearRange: [number, number] = [years[0], years[years.length - 1]];
  const medianYear = years[Math.floor(years.length / 2)];

  const domainCounts = new Map<DomainId, number>();
  const sphereCounts = new Map<CulturalSphere, number>();
  let topThinker: VisualNode | undefined;

  for (const m of source) {
    const d = getThinkerPrimaryDomain(m);
    domainCounts.set(d, (domainCounts.get(d) || 0) + 1);

    const s = getThinkerSphere(m);
    sphereCounts.set(s, (sphereCounts.get(s) || 0) + 1);

    if (!topThinker || (m.importanceScore || 0) > (topThinker.importanceScore || 0)) {
      topThinker = m;
    }
  }

  const dominantDomain = [...domainCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const dominantSphere = [...sphereCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

  return {
    yearRange,
    medianYear,
    dominantDomain,
    dominantSphere,
    topThinkerName: topThinker?.name,
  };
}

function estimateClusterRadius(count: number, spacingMultiplier: number): number {
  const scale = spacingMultiplier / 1.9;
  return (150 + Math.sqrt(Math.max(1, count)) * 84) * scale;
}

/**
 * Arranges cluster centroids cleanly in 2D graph space without overlapping territories.
 * Temporal modes flow left-to-right; categorical/multi-dimensional modes form a balanced archipelago.
 */
export function layoutClusterCentroids(
  clusters: ClusterDescriptor[],
  isTemporalAxis: boolean,
  spacingMultiplier: number
): void {
  const m = clusters.length;
  if (m === 0) return;
  if (m === 1) {
    clusters[0].centroid = { x: 0, y: 0 };
    return;
  }

  const radii = clusters.map((c) => estimateClusterRadius(c.count, spacingMultiplier));
  const gap = 150 * (spacingMultiplier / 1.9);

  if (isTemporalAxis) {
    // Left-to-right chronological waves with gentle alternating Y bands
    const positionsX: number[] = [0];
    for (let i = 1; i < m; i++) {
      positionsX.push(positionsX[i - 1] + radii[i - 1] + radii[i] + gap * 0.7);
    }
    const midX = (positionsX[0] + positionsX[m - 1]) / 2;
    for (let i = 0; i < m; i++) {
      const yOffset = (i % 2 === 0 ? -1 : 1) * Math.min(220, radii[i] * 0.35);
      clusters[i].centroid = {
        x: Math.round(positionsX[i] - midX),
        y: Math.round(yOffset),
      };
    }
    return;
  }

  const totalCount = clusters.reduce((sum, c) => sum + c.count, 0);
  const largestIdx = clusters.reduce(
    (best, c, idx) => (c.count > clusters[best].count ? idx : best),
    0
  );
  const hasDominantHub = m >= 3 && clusters[largestIdx].count / Math.max(1, totalCount) >= 0.4;

  if (hasDominantHub) {
    // Place dominant territory at origin and surround with satellite islands
    const hubRadius = radii[largestIdx];
    const satellites = clusters.map((_, i) => i).filter((i) => i !== largestIdx);
    const satSumDiam = satellites.reduce((acc, idx) => acc + radii[idx] * 2 + gap, 0);
    const maxSatRadius = Math.max(...satellites.map((idx) => radii[idx]));
    const ringRadius = Math.max(
      hubRadius + maxSatRadius + gap * 1.15,
      satSumDiam / (2 * Math.PI)
    );

    clusters[largestIdx].centroid = { x: 0, y: 0 };
    satellites.forEach((cIdx, sIdx) => {
      const angle = (sIdx / satellites.length) * Math.PI * 2 - Math.PI / 2;
      clusters[cIdx].centroid = {
        x: Math.round(Math.cos(angle) * ringRadius),
        y: Math.round(Math.sin(angle) * ringRadius),
      };
    });
  } else {
    // Balanced archipelago ring sized by total island circumference
    const totalCircumference = radii.reduce((acc, r) => acc + r * 2 + gap, 0);
    const ringRadius = Math.max(360, totalCircumference / (2 * Math.PI));
    clusters.forEach((c, idx) => {
      const angle = (idx / m) * Math.PI * 2 - Math.PI * 0.75;
      c.centroid = {
        x: Math.round(Math.cos(angle) * ringRadius),
        y: Math.round(Math.sin(angle) * ringRadius),
      };
    });
  }

  // Pairwise circle-packing relaxation to guarantee zero territory overlap
  for (let iter = 0; iter < 40; iter++) {
    for (let i = 0; i < m; i++) {
      for (let j = i + 1; j < m; j++) {
        const dx = clusters[j].centroid.x - clusters[i].centroid.x;
        const dy = clusters[j].centroid.y - clusters[i].centroid.y;
        const dist = Math.hypot(dx, dy) || 1;
        const minDist = radii[i] + radii[j] + gap;
        if (dist < minDist) {
          const push = (minDist - dist) * 0.5;
          const ux = dx / dist;
          const uy = dy / dist;
          clusters[i].centroid.x -= ux * push;
          clusters[i].centroid.y -= uy * push;
          clusters[j].centroid.x += ux * push;
          clusters[j].centroid.y += uy * push;
        }
      }
    }
  }

  // Re-center mean centroid near (0, 0)
  const meanX = clusters.reduce((s, c) => s + c.centroid.x, 0) / m;
  const meanY = clusters.reduce((s, c) => s + c.centroid.y, 0) / m;
  for (const c of clusters) {
    c.centroid.x = Math.round(c.centroid.x - meanX);
    c.centroid.y = Math.round(c.centroid.y - meanY);
  }
}

/**
 * Computes cluster assignments, metadata, and spatial island centroids for the active graph.
 * Returns empty result when mode === 'chronological'.
 */
export function computeClustersForGraph(
  nodes: VisualNode[],
  links: VisualLink[],
  config: ClusteringConfig,
  eras: Era[],
  spacingMultiplier = 1.9
): ClusterComputationResult {
  const nodeToClusterId = new Map<string, string>();
  const clusterById = new Map<string, ClusterDescriptor>();

  if (config.mode === 'chronological' || nodes.length === 0) {
    return {
      mode: config.mode,
      clusters: [],
      nodeToClusterId,
      clusterById,
    };
  }

  const philosophers = nodes.filter((n) => n.type === 'philosopher');
  const concepts = nodes.filter((n) => n.type === 'concept');
  const eraMap = new Map(eras.map((e) => [e.id, e]));
  const philClusterMap = new Map<string, string>();

  // Draft cluster buckets: id -> { label, subtitle, color, colorDark, members }
  const buckets = new Map<
    string,
    {
      label: string;
      subtitle?: string;
      color: string;
      colorDark: string;
      order: number;
      members: VisualNode[];
    }
  >();

  const ensureBucket = (
    id: string,
    meta: { label: string; subtitle?: string; color: string; colorDark: string; order: number }
  ) => {
    if (!buckets.has(id)) {
      buckets.set(id, { ...meta, members: [] });
    }
    return buckets.get(id)!;
  };

  if (config.mode === 'domain') {
    const domainOrder: Record<string, number> = {
      philosophy: 0,
      psychology: 1,
      sociology: 2,
      interdisciplinary: 3,
    };

    for (const p of philosophers) {
      const pDomains = getThinkerDomains(p);
      const isBridge = config.separateBridges && pDomains.length >= 2;
      const clusterId = isBridge ? 'interdisciplinary' : getThinkerPrimaryDomain(p);

      if (clusterId === 'interdisciplinary') {
        ensureBucket('interdisciplinary', {
          label: 'Interdisciplinary Bridges',
          subtitle: 'Cross-domain synthesis',
          color: '#b45309',
          colorDark: '#fbbf24',
          order: 3,
        }).members.push(p);
      } else {
        const dMeta = DOMAINS.find((d) => d.id === clusterId) || DOMAINS[0];
        ensureBucket(dMeta.id, {
          label: dMeta.name,
          subtitle: dMeta.shortName,
          color: dMeta.color,
          colorDark: dMeta.colorDark,
          order: domainOrder[dMeta.id] ?? 9,
        }).members.push(p);
      }
      philClusterMap.set(p.id, clusterId);
    }
  } else if (config.mode === 'region') {
    CULTURAL_SPHERE_METAS.forEach((meta, idx) => {
      // Only populated buckets will remain after filtering empty ones
      buckets.set(meta.id, {
        label: meta.label,
        subtitle: meta.shortLabel,
        color: meta.color,
        colorDark: meta.colorDark,
        order: idx,
        members: [],
      });
    });

    for (const p of philosophers) {
      const sphere = getThinkerSphere(p);
      const bucket = buckets.get(sphere) || buckets.get('western')!;
      bucket.members.push(p);
      philClusterMap.set(p.id, sphere);
    }
  } else if (config.mode === 'time' && config.timeGrouping === 'eras') {
    eras.forEach((era, idx) => {
      buckets.set(era.id, {
        label: era.name,
        subtitle: `${formatYearShort(era.startYear)} – ${formatYearShort(era.endYear)}`,
        color: era.color,
        colorDark: era.color,
        order: idx,
        members: [],
      });
    });

    for (const p of philosophers) {
      const eraId = p.eraId;
      if (!buckets.has(eraId)) {
        const era = eraMap.get(eraId);
        ensureBucket(eraId, {
          label: era?.name || eraId,
          color: era?.color || '#3b82f6',
          colorDark: era?.color || '#60a5fa',
          order: 99,
        });
      }
      buckets.get(eraId)!.members.push(p);
      philClusterMap.set(p.id, eraId);
    }
  } else {
    // Algorithmic K-Means++ mode ('kmeans' or 'time' with timeGrouping === 'kmeans')
    const activeDims: KMeansDimension[] =
      config.mode === 'time' ? ['time'] : config.kmeansDimensions;
    const sortedPhils = [...philosophers].sort((a, b) => a.id.localeCompare(b.id));
    const vectorMap = buildThinkerFeatureVectors(sortedPhils, links, activeDims);
    const items: KMeansItem[] = sortedPhils.map((p) => ({
      id: p.id,
      vector: vectorMap.get(p.id) || [0],
    }));

    const seedInput = `${config.mode}:${config.k}:${activeDims.join(',')}:${sortedPhils.map((p) => p.id).join('|')}`;
    const kmeansOut = runKMeansPlusPlus(items, config.k, hashString(seedInput));

    // Group thinkers by numeric cluster index
    const rawGroups = new Map<number, VisualNode[]>();
    for (const p of sortedPhils) {
      const idx = kmeansOut.assignments.get(p.id) ?? 0;
      if (!rawGroups.has(idx)) rawGroups.set(idx, []);
      rawGroups.get(idx)!.push(p);
    }

    // Sort groups chronologically by median year so Roman numerals I..K read naturally
    const orderedGroups = [...rawGroups.entries()]
      .map(([rawIdx, members]) => ({
        rawIdx,
        members,
        stats: computeClusterStats(members),
      }))
      .sort((a, b) => a.stats.medianYear - b.stats.medianYear);

    const isPureTime = activeDims.length === 1 && activeDims[0] === 'time';

    orderedGroups.forEach((grp, ordinal) => {
      const clusterId = `kmeans-${ordinal + 1}`;
      const roman = ROMAN_NUMERALS[ordinal] || String(ordinal + 1);
      const palette = KMEANS_PALETTE[ordinal % KMEANS_PALETTE.length];
      const yrText = grp.stats.yearRange
        ? `${formatYearShort(grp.stats.yearRange[0])} – ${formatYearShort(grp.stats.yearRange[1])}`
        : undefined;

      let label: string;
      let subtitle: string | undefined;

      if (isPureTime) {
        label = `Wave ${roman}`;
        subtitle = yrText;
      } else {
        const sphereShort = grp.stats.dominantSphere
          ? CULTURAL_SPHERE_METAS.find((s) => s.id === grp.stats.dominantSphere)?.shortLabel
          : undefined;
        const domainShort = grp.stats.dominantDomain
          ? DOMAINS.find((d) => d.id === grp.stats.dominantDomain)?.shortName
          : undefined;
        const focusTag = [sphereShort, domainShort].filter(Boolean).join(' · ');
        label = focusTag ? `Cluster ${roman} · ${focusTag}` : `Cluster ${roman}`;
        subtitle = yrText || grp.stats.topThinkerName;
      }

      buckets.set(clusterId, {
        label,
        subtitle,
        color: palette.color,
        colorDark: palette.colorDark,
        order: ordinal,
        members: grp.members,
      });

      for (const m of grp.members) {
        philClusterMap.set(m.id, clusterId);
      }
    });
  }

  // Tether concept nodes to their introducer's cluster (with domain/era fallback)
  for (const c of concepts) {
    const conceptData = c.data as Concept | undefined;
    const introId = conceptData?.introducedBy;
    let assignedClusterId = introId ? philClusterMap.get(introId) : undefined;

    if (!assignedClusterId || !buckets.has(assignedClusterId)) {
      if (config.mode === 'domain') {
        const dId = conceptData?.domainId || getThinkerPrimaryDomain(c);
        if (buckets.has(dId)) assignedClusterId = dId;
      } else if (config.mode === 'time' && config.timeGrouping === 'eras') {
        if (buckets.has(c.eraId)) assignedClusterId = c.eraId;
      }
    }

    // Last resort fallback: assign to first non-empty bucket matching domain/era or largest bucket
    if (!assignedClusterId || !buckets.has(assignedClusterId)) {
      const nonEmpty = [...buckets.entries()].filter(([, b]) => b.members.length > 0);
      if (nonEmpty.length > 0) {
        nonEmpty.sort((a, b) => b[1].members.length - a[1].members.length);
        assignedClusterId = nonEmpty[0][0];
      }
    }

    if (assignedClusterId && buckets.has(assignedClusterId)) {
      buckets.get(assignedClusterId)!.members.push(c);
    }
  }

  // Materialize non-empty ClusterDescriptors
  const clusters: ClusterDescriptor[] = [...buckets.entries()]
    .filter(([, b]) => b.members.length > 0)
    .sort((a, b) => a[1].order - b[1].order)
    .map(([id, b]) => {
      const stats = computeClusterStats(b.members);
      const philosopherCount = b.members.filter((m) => m.type === 'philosopher').length;
      const conceptCount = b.members.length - philosopherCount;
      const descriptor: ClusterDescriptor = {
        id,
        label: b.label,
        subtitle: b.subtitle,
        color: b.color,
        colorDark: b.colorDark,
        centroid: { x: 0, y: 0 },
        nodeIds: b.members.map((m) => m.id),
        count: b.members.length,
        philosopherCount,
        conceptCount,
        yearRange: stats.yearRange,
        dominantDomain: stats.dominantDomain,
        dominantSphere: stats.dominantSphere,
      };

      for (const m of b.members) {
        nodeToClusterId.set(m.id, id);
      }
      clusterById.set(id, descriptor);
      return descriptor;
    });

  const isTemporalAxis =
    config.mode === 'time' ||
    (config.mode === 'kmeans' &&
      config.kmeansDimensions.length === 1 &&
      config.kmeansDimensions[0] === 'time');

  layoutClusterCentroids(clusters, isTemporalAxis, spacingMultiplier);

  return {
    mode: config.mode,
    clusters,
    nodeToClusterId,
    clusterById,
  };
}
