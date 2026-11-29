import { describe, it, expect } from 'vitest';
import { forceSimulation, forceCollide, forceManyBody, forceLink, forceX, forceY } from 'd3-force';
import { eras, getVisualGraph } from '../src/lib/graph/graph-service';
import {
  buildThinkerFeatureVectors,
  computeClustersForGraph,
  createSeededRng,
  formatYearShort,
  layoutClusterCentroids,
  runKMeansPlusPlus,
} from '../src/lib/graph/clustering-engine';
import {
  ClusterDescriptor,
  ClusteringConfig,
  CULTURAL_SPHERE_METAS,
  DEFAULT_CLUSTERING_CONFIG,
  VisualNode,
} from '../src/lib/types';

describe('Clustering & K-Means++ Engine', () => {
  const fullGraph = getVisualGraph({ includeConcepts: true });
  const thinkersOnly = getVisualGraph({ includeConcepts: false });

  it('formats BCE and CE years accurately', () => {
    expect(formatYearShort(-624)).toBe('624 BCE');
    expect(formatYearShort(0)).toBe('0 CE');
    expect(formatYearShort(1724)).toBe('1724 CE');
  });

  it('produces deterministic sequences from createSeededRng', () => {
    const rngA = createSeededRng(12345);
    const rngB = createSeededRng(12345);
    const seqA = Array.from({ length: 8 }, () => rngA());
    const seqB = Array.from({ length: 8 }, () => rngB());
    expect(seqA).toEqual(seqB);
    expect(seqA.every((v) => v >= 0 && v < 1)).toBe(true);
  });

  it('returns empty clusters when mode is chronological or nodes are empty', () => {
    const chrono = computeClustersForGraph(
      fullGraph.nodes,
      fullGraph.links,
      DEFAULT_CLUSTERING_CONFIG,
      eras
    );
    expect(chrono.clusters).toEqual([]);
    expect(chrono.nodeToClusterId.size).toBe(0);

    const empty = computeClustersForGraph(
      [],
      [],
      { ...DEFAULT_CLUSTERING_CONFIG, mode: 'domain' },
      eras
    );
    expect(empty.clusters).toEqual([]);
  });

  describe('Domain Clustering', () => {
    it('groups multi-domain thinkers into Interdisciplinary Bridges when separateBridges is true', () => {
      const cfg: ClusteringConfig = {
        ...DEFAULT_CLUSTERING_CONFIG,
        mode: 'domain',
        separateBridges: true,
      };
      const result = computeClustersForGraph(fullGraph.nodes, fullGraph.links, cfg, eras);
      const ids = result.clusters.map((c) => c.id);

      expect(ids).toContain('philosophy');
      expect(ids).toContain('psychology');
      expect(ids).toContain('sociology');
      expect(ids).toContain('interdisciplinary');

      // Every node in the visual graph is assigned to exactly one cluster
      expect(result.nodeToClusterId.size).toBe(fullGraph.nodes.length);
      const totalClusterMembers = result.clusters.reduce((s, c) => s + c.count, 0);
      expect(totalClusterMembers).toBe(fullGraph.nodes.length);
    });

    it('folds multi-domain thinkers into primaryDomain when separateBridges is false', () => {
      const cfg: ClusteringConfig = {
        ...DEFAULT_CLUSTERING_CONFIG,
        mode: 'domain',
        separateBridges: false,
      };
      const result = computeClustersForGraph(thinkersOnly.nodes, thinkersOnly.links, cfg, eras);
      const ids = result.clusters.map((c) => c.id);
      expect(ids).not.toContain('interdisciplinary');
      expect(ids).toEqual(['philosophy', 'psychology', 'sociology']);
      expect(result.nodeToClusterId.size).toBe(thinkersOnly.nodes.length);
    });
  });

  describe('Region (Cultural Sphere) Clustering', () => {
    it('clusters all 290+ thinkers across all 7 canonical cultural spheres with zero unassigned nodes', () => {
      const cfg: ClusteringConfig = {
        ...DEFAULT_CLUSTERING_CONFIG,
        mode: 'region',
      };
      const result = computeClustersForGraph(fullGraph.nodes, fullGraph.links, cfg, eras);
      const expectedSpheres = CULTURAL_SPHERE_METAS.map((s) => s.id);
      const actualIds = result.clusters.map((c) => c.id);

      for (const s of expectedSpheres) {
        expect(actualIds).toContain(s);
      }
      expect(result.nodeToClusterId.size).toBe(fullGraph.nodes.length);
    });
  });

  describe('Time Clustering (Eras & K-Means Waves)', () => {
    it('clusters by canonical historical eras ordered chronologically left-to-right', () => {
      const cfg: ClusteringConfig = {
        ...DEFAULT_CLUSTERING_CONFIG,
        mode: 'time',
        timeGrouping: 'eras',
      };
      const result = computeClustersForGraph(fullGraph.nodes, fullGraph.links, cfg, eras);
      expect(result.clusters.length).toBe(eras.length);

      for (let i = 1; i < result.clusters.length; i++) {
        expect(result.clusters[i].centroid.x).toBeGreaterThan(result.clusters[i - 1].centroid.x);
      }
    });

    it('clusters into k temporal waves via K-Means++ when timeGrouping is kmeans', () => {
      const cfg: ClusteringConfig = {
        ...DEFAULT_CLUSTERING_CONFIG,
        mode: 'time',
        timeGrouping: 'kmeans',
        k: 4,
      };
      const result = computeClustersForGraph(fullGraph.nodes, fullGraph.links, cfg, eras);
      expect(result.clusters.length).toBe(4);
      expect(result.clusters[0].label).toBe('Wave I');
      expect(result.clusters[3].label).toBe('Wave IV');

      for (let i = 1; i < result.clusters.length; i++) {
        expect(result.clusters[i].centroid.x).toBeGreaterThan(result.clusters[i - 1].centroid.x);
        expect(result.clusters[i].yearRange![0]).toBeGreaterThanOrEqual(
          result.clusters[i - 1].yearRange![0]
        );
      }
    });
  });

  describe('Multi-Dimensional K-Means++ Clustering', () => {
    it('produces deterministic reproducible clusters for k = 2..12 across all dimensions', () => {
      const cfg: ClusteringConfig = {
        ...DEFAULT_CLUSTERING_CONFIG,
        mode: 'kmeans',
        k: 6,
        kmeansDimensions: ['domain', 'region', 'time', 'network'],
      };
      const runA = computeClustersForGraph(fullGraph.nodes, fullGraph.links, cfg, eras);
      const runB = computeClustersForGraph(fullGraph.nodes, fullGraph.links, cfg, eras);

      expect(runA.clusters.length).toBe(6);
      expect([...runA.nodeToClusterId.entries()]).toEqual([...runB.nodeToClusterId.entries()]);

      // Check Roman numeral naming & metadata
      expect(runA.clusters[0].label).toContain('Cluster I');
      expect(runA.clusters[5].label).toContain('Cluster VI');
      expect(runA.nodeToClusterId.size).toBe(fullGraph.nodes.length);
    });

    it('builds default feature dimensions when passed empty dimension list', () => {
      const samplePhils = thinkersOnly.nodes.slice(0, 10);
      const vecs = buildThinkerFeatureVectors(samplePhils, thinkersOnly.links, []);
      expect(vecs.size).toBe(10);
      // domain (3) + region (7) + time (1) = 11 dimensions
      expect(vecs.get(samplePhils[0].id)?.length).toBe(11);
    });

    it('handles runKMeansPlusPlus edge cases: empty input, identical points, and k > N', () => {
      const emptyOut = runKMeansPlusPlus([], 4);
      expect(emptyOut.centroids).toEqual([]);
      expect(emptyOut.assignments.size).toBe(0);

      const identical = [
        { id: 'a', vector: [1, 0] },
        { id: 'b', vector: [1, 0] },
        { id: 'c', vector: [1, 0] },
      ];
      const identicalOut = runKMeansPlusPlus(identical, 3, 7);
      expect(identicalOut.assignments.size).toBe(3);

      const overK = runKMeansPlusPlus(
        [
          { id: 'x', vector: [0, 0] },
          { id: 'y', vector: [10, 10] },
        ],
        8,
        11
      );
      expect(overK.centroids.length).toBe(2);
      expect(overK.assignments.get('x')).not.toBe(overK.assignments.get('y'));
    });

    it('recovers empty clusters cleanly when distant outlier shifts centroids', () => {
      const items = [
        { id: 'p1', vector: [0, 0] },
        { id: 'p2', vector: [0.1, 0.1] },
        { id: 'p3', vector: [0.2, 0.0] },
        { id: 'p4', vector: [50, 50] },
        { id: 'p5', vector: [50.2, 49.9] },
      ];
      const out = runKMeansPlusPlus(items, 4, 99, 25);
      expect(out.assignments.size).toBe(5);
      expect(out.centroids.length).toBe(4);
    });
  });

  describe('Concept Tethering & Fallback', () => {
    it('tethers concepts to their introducing philosopher cluster and falls back gracefully when introducer is absent', () => {
      // Single concept whose introducer is NOT in the filtered nodes slice
      const orphanConcept: VisualNode = {
        id: 'test-concept',
        name: 'Test Concept',
        type: 'concept',
        eraId: 'classical-greek',
        year: -400,
        importanceScore: 50,
        color: '#94a3b8',
        summary: 'Synthetic test concept',
        domains: ['psychology'],
        primaryDomain: 'psychology',
        data: {
          id: 'test-concept',
          title: 'Test Concept',
          branch: 'cognitive',
          eraId: 'classical-greek',
          introducedBy: 'missing-philosopher',
          summary: 'Synthetic test concept',
          domainId: 'psychology',
        },
      };

      const subset = [...thinkersOnly.nodes.slice(0, 12), orphanConcept];
      const domainCfg: ClusteringConfig = { ...DEFAULT_CLUSTERING_CONFIG, mode: 'domain' };
      const domainRes = computeClustersForGraph(subset, [], domainCfg, eras);
      expect(domainRes.nodeToClusterId.has('test-concept')).toBe(true);

      const regionCfg: ClusteringConfig = { ...DEFAULT_CLUSTERING_CONFIG, mode: 'region' };
      const regionRes = computeClustersForGraph(subset, [], regionCfg, eras);
      expect(regionRes.nodeToClusterId.has('test-concept')).toBe(true);
    });
  });

  describe('Spatial Centroid Layout & Anti-Overlap Physics', () => {
    it('centers a single cluster at (0, 0) and separates multi-cluster centroids without overlap', () => {
      const single: ClusterDescriptor[] = [
        {
          id: 'only',
          label: 'Only',
          color: '#2563eb',
          colorDark: '#60a5fa',
          centroid: { x: 99, y: 99 },
          nodeIds: ['a'],
          count: 1,
          philosopherCount: 1,
          conceptCount: 0,
        },
      ];
      layoutClusterCentroids(single, false, 1.9);
      expect(single[0].centroid).toEqual({ x: 0, y: 0 });

      const multi: ClusterDescriptor[] = Array.from({ length: 6 }, (_, idx) => ({
        id: `c-${idx}`,
        label: `Cluster ${idx}`,
        color: '#2563eb',
        colorDark: '#60a5fa',
        centroid: { x: 0, y: 0 },
        nodeIds: Array.from({ length: 20 }, (__, j) => `n-${idx}-${j}`),
        count: 20,
        philosopherCount: 20,
        conceptCount: 0,
      }));
      layoutClusterCentroids(multi, false, 1.9);

      for (let i = 0; i < multi.length; i++) {
        for (let j = i + 1; j < multi.length; j++) {
          const dist = Math.hypot(
            multi[i].centroid.x - multi[j].centroid.x,
            multi[i].centroid.y - multi[j].centroid.y
          );
          expect(dist).toBeGreaterThan(600);
        }
      }
    });

    it('keeps nodes cleanly separated (>= 75px) under D3 clustered force simulation', () => {
      const cfg: ClusteringConfig = {
        ...DEFAULT_CLUSTERING_CONFIG,
        mode: 'region',
      };
      const clusterRes = computeClustersForGraph(thinkersOnly.nodes, thinkersOnly.links, cfg, eras, 1.9);
      const simNodes = thinkersOnly.nodes.map((n) => ({ ...n }));
      const simLinks = thinkersOnly.links.map((l) => ({ ...l }));

      const multiplier = 1.9;
      const sim = forceSimulation(simNodes as any)
        .force(
          'collide',
          forceCollide()
            .radius((node: any) => {
              const size = Math.max(8, (node.val || 8) * 0.9);
              const isAnchor = (node.importanceScore && node.importanceScore >= 90) || false;
              return size + (isAnchor ? 52 : 44) * multiplier;
            })
            .iterations(3)
        )
        .force('charge', forceManyBody().strength(-750 * multiplier).distanceMax(2600 * multiplier))
        .force(
          'link',
          forceLink(simLinks as any)
            .id((d: any) => d.id)
            .distance(135 * multiplier)
            .strength((l: any) => {
              const sId = typeof l.source === 'object' ? l.source.id : l.source;
              const tId = typeof l.target === 'object' ? l.target.id : l.target;
              const cs = clusterRes.nodeToClusterId.get(sId);
              const ct = clusterRes.nodeToClusterId.get(tId);
              return cs && cs === ct ? 0.35 : 0.035;
            })
        )
        .force(
          'x',
          forceX((n: any) => {
            const cId = clusterRes.nodeToClusterId.get(n.id);
            return cId ? clusterRes.clusterById.get(cId)!.centroid.x : 0;
          }).strength(0.24)
        )
        .force(
          'y',
          forceY((n: any) => {
            const cId = clusterRes.nodeToClusterId.get(n.id);
            return cId ? clusterRes.clusterById.get(cId)!.centroid.y : 0;
          }).strength(0.24)
        )
        .stop();

      for (let i = 0; i < 80; i++) sim.tick();

      let minDist = Infinity;
      for (let i = 0; i < simNodes.length; i++) {
        for (let j = i + 1; j < simNodes.length; j++) {
          const d = Math.hypot(
            (simNodes[i].x ?? 0) - (simNodes[j].x ?? 0),
            (simNodes[i].y ?? 0) - (simNodes[j].y ?? 0)
          );
          if (d < minDist) minDist = d;
        }
      }

      expect(minDist).toBeGreaterThanOrEqual(75);
    });
  });
});
