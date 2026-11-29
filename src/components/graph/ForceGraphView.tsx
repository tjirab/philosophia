'use client';

import React, { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { forceCollide, forceManyBody, forceLink, forceX, forceY } from 'd3-force';
import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
import {
  VisualNode,
  VisualLink,
  Branch,
  DomainId,
  Era,
  ExplorationState,
  ScoringMethodology,
  ClusteringConfig,
  DEFAULT_CLUSTERING_CONFIG,
  ClusterComputationResult,
  getEdgeTypeConfig,
} from '../../lib/types';
import { useTheme } from '../../lib/theme-context';
import { HoverNodeCard } from './HoverNodeCard';
import { GraphLayersMenu } from './GraphLayersMenu';
import { EpochNavigator } from '../timeline/EpochNavigator';
import { ExplorationHud } from '../exploration/ExplorationHud';
import { useClickOutside } from '../../lib/hooks/useClickOutside';
import { drawCartographicGrid, GridBounds } from '../../lib/graph/grid-renderer';
import { drawClusterTerritories } from '../../lib/graph/cluster-renderer';
import { computeClustersForGraph } from '../../lib/graph/clustering-engine';
import { drawExplorationAtmosphere, drawCartographicBeacon, drawAmbientParchmentMist } from '../../lib/graph/fog-renderer';
import { getAssetUrl } from '../../lib/assets';
import {
  getNodeMonogram,
  getNodeRadius,
  drawPortraitMedallion,
  preloadPortrait,
  getPortraitFromCache,
  getPortraitSprite,
} from '../../lib/graph/portrait-renderer';
import {
  isNodeVisibleInViewport,
  isSimpleLod,
  measureLabelWidthCached,
} from '../../lib/graph/canvas-perf';
import {
  getArrowLength,
  ARROW_REL_POS,
  getArrowColor,
  getLinkColor,
  getLinkWidth,
  getLinkLineDash,
  paintLinkPointerArea,
} from '../../lib/graph/arrow-styling';

// Dynamically import ForceGraph2D with ssr disabled
const ForceGraph2D = dynamic(() => import('react-force-graph-2d'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center bg-[var(--bg-main)] text-[var(--text-muted)] font-serif">
      <div className="flex flex-col items-center gap-3">
        <div className="w-8 h-8 border-2 border-[var(--gold-accent)] border-t-transparent rounded-full animate-spin" />
        <span className="text-sm tracking-wide">Drawing the Constellation of Thought...</span>
      </div>
    </div>
  ),
});

interface ForceGraphViewProps {
  nodes: VisualNode[];
  links: VisualLink[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  selectedEdgeId?: string | null;
  onSelectEdge?: (edgeId: string | null) => void;
  highlightedPathNodes: string[];
  onClearPath: () => void;
  selectedDomain?: DomainId | 'all';
  onSelectDomain?: (domain: DomainId | 'all') => void;
  interdisciplinaryOnly?: boolean;
  onToggleInterdisciplinaryOnly?: () => void;
  selectedBranch: Branch | 'all';
  onSelectBranch: (branch: Branch | 'all') => void;
  showConcepts: boolean;
  onToggleConcepts: () => void;
  onOpenLegend: () => void;
  eras: Era[];
  selectedEraId: string;
  onSelectEra: (eraId: string) => void;
  isolateEra: boolean;
  onToggleIsolateEra: (isolate: boolean) => void;
  isExplorationMode?: boolean;
  onToggleExplorationMode?: (enabled: boolean) => void;
  explorationFilter?: ExplorationState | 'all';
  onSelectExplorationFilter?: (filter: ExplorationState | 'all') => void;
  methodology?: ScoringMethodology;
  onSelectMethodology?: (methodology: ScoringMethodology) => void;
  clusteringConfig?: ClusteringConfig;
  onChangeClusteringConfig?: (config: ClusteringConfig) => void;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function ForceGraphView({
  nodes,
  links,
  selectedNodeId,
  onSelectNode,
  selectedEdgeId,
  onSelectEdge,
  highlightedPathNodes,
  onClearPath,
  selectedDomain = 'all',
  onSelectDomain,
  interdisciplinaryOnly = false,
  onToggleInterdisciplinaryOnly,
  selectedBranch,
  onSelectBranch,
  showConcepts,
  onToggleConcepts,
  onOpenLegend,
  eras,
  selectedEraId,
  onSelectEra,
  isolateEra,
  onToggleIsolateEra,
  isExplorationMode,
  onToggleExplorationMode,
  explorationFilter,
  onSelectExplorationFilter,
  methodology = 'canonical',
  onSelectMethodology,
  clusteringConfig: propClusteringConfig,
  onChangeClusteringConfig,
}: ForceGraphViewProps) {
  const fgRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { resolvedTheme } = useTheme();
  const [dimensions, setDimensions] = useState({ width: 1200, height: 800 });
  const [hoveredNode, setHoveredNode] = useState<VisualNode | null>(null);
  const [hoverPosition, setHoverPosition] = useState<{ x: number; y: number } | null>(null);
  const [spacingMultiplier, setSpacingMultiplier] = useState<number>(1.9); // 1.9x generous balanced default to ensure zero overlap
  const [internalClusteringConfig, setInternalClusteringConfig] = useState<ClusteringConfig>(DEFAULT_CLUSTERING_CONFIG);
  const [focusedClusterId, setFocusedClusterId] = useState<string | null>(null);
  const [portraitsLoadedVersion, setPortraitsLoadedVersion] = useState<number>(0);
  const portraitFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevSpacingMultiplierRef = useRef<number>(1.9);
  const hasInitialFitRef = useRef<boolean>(false);
  const hasConfiguredForcesRef = useRef<boolean>(false);
  const viewportBoundsRef = useRef<GridBounds | null>(null);
  const hoveredNodeIdRef = useRef<string | null>(null);

  const clusteringConfig = propClusteringConfig ?? internalClusteringConfig;
  const handleClusteringChange = onChangeClusteringConfig ?? setInternalClusteringConfig;

  const clusterResult = useMemo(
    () => computeClustersForGraph(nodes, links, clusteringConfig, eras, spacingMultiplier),
    [nodes, links, clusteringConfig, eras, spacingMultiplier]
  );
  const clusterResultRef = useRef<ClusterComputationResult>(clusterResult);
  clusterResultRef.current = clusterResult;

  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  // Local exploration state with props fallback
  const [internalExplorationMode, setInternalExplorationMode] = useState<boolean>(false);
  const [internalExplorationFilter, setInternalExplorationFilter] = useState<ExplorationState | 'all'>('all');

  const isExplorationActive = isExplorationMode !== undefined ? isExplorationMode : internalExplorationMode;
  const toggleExploration = onToggleExplorationMode || setInternalExplorationMode;

  const currentExplorationFilter = explorationFilter !== undefined ? explorationFilter : internalExplorationFilter;
  const setExplorationFilter = onSelectExplorationFilter || setInternalExplorationFilter;

  // Store mouse world position in a ref so Exploration Mode lantern tracking never triggers React re-renders
  const mouseWorldPosRef = useRef<{ x: number; y: number } | null>(null);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!isExplorationActive || !fgRef.current) return;
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const clientX = e.clientX - rect.left;
      const clientY = e.clientY - rect.top;
      if (typeof fgRef.current.screen2GraphCoords === 'function') {
        const coords = fgRef.current.screen2GraphCoords(clientX, clientY);
        if (coords && Number.isFinite(coords.x) && Number.isFinite(coords.y)) {
          mouseWorldPosRef.current = coords;
        }
      }
    },
    [isExplorationActive]
  );

  const handleMouseLeave = useCallback(() => {
    mouseWorldPosRef.current = null;
  }, []);

  // Reheat physics simulation smoothly when methodology changes so node sizes resize gracefully
  useEffect(() => {
    if (fgRef.current && typeof fgRef.current.d3ReheatSimulation === 'function') {
      fgRef.current.d3ReheatSimulation();
    }
  }, [methodology]);


  // Coordinate cache to preserve live simulation positions across re-renders and filter changes
  const nodeCoordinatesRef = useRef<Map<string, { x: number; y: number; vx?: number; vy?: number }>>(new Map());

  // Stabilize incoming nodes by preserving live simulation coordinates from physics engine
  const stabilizedNodes = useMemo(() => {
    return nodes.map((node) => {
      const cached = nodeCoordinatesRef.current.get(node.id);
      if (cached && typeof cached.x === 'number' && typeof cached.y === 'number' && Number.isFinite(cached.x) && Number.isFinite(cached.y)) {
        return {
          ...node,
          x: cached.x,
          y: cached.y,
          vx: cached.vx,
          vy: cached.vy,
        };
      }
      return node;
    });
  }, [nodes]);

  // Memoize graphData so ForceGraph2D does not re-trigger physics simulation on component re-renders
  const graphData = useMemo(() => ({ nodes: stabilizedNodes, links }), [stabilizedNodes, links]);

  // Batch canvas repaints when portrait images finish loading (never reheat D3 physics)
  const notifyLoaded = useCallback(() => {
    if (portraitFlushTimerRef.current) return;
    portraitFlushTimerRef.current = setTimeout(() => {
      portraitFlushTimerRef.current = null;
      setPortraitsLoadedVersion((v) => v + 1);
      if (fgRef.current && typeof fgRef.current.resumeAnimation === 'function') {
        fgRef.current.resumeAnimation();
      }
    }, 120);
  }, []);

  // Resize listener
  useEffect(() => {
    const updateDimensions = () => {
      if (containerRef.current) {
        setDimensions({
          width: containerRef.current.clientWidth,
          height: containerRef.current.clientHeight,
        });
      }
    };
    updateDimensions();
    window.addEventListener('resize', updateDimensions);
    return () => window.removeEventListener('resize', updateDimensions);
  }, []);

  // Preload philosopher portraits with priority tiering to prevent network bottlenecks
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let mounted = true;
    let timerId: any = null;
    const onAnyLoad = () => {
      if (mounted) notifyLoaded();
    };

    const philNodes = nodes.filter((n) => n.type === 'philosopher');
    // Tier 1: Canonical anchors (importanceScore >= 85) loaded immediately
    const anchors = philNodes.filter((n) => (n.importanceScore || 0) >= 85);
    const secondary = philNodes.filter((n) => (n.importanceScore || 0) < 85);

    anchors.forEach((n) => {
      const url = getAssetUrl(n.imageUrl || `/portraits/${n.id}.jpg`);
      preloadPortrait(url, onAnyLoad, onAnyLoad);
    });

    // Tier 2: Stagger secondary portraits in small non-blocking chunks
    let index = 0;
    const loadNextBatch = () => {
      if (!mounted || index >= secondary.length) return;
      const batch = secondary.slice(index, index + 10);
      batch.forEach((n) => {
        const url = getAssetUrl(n.imageUrl || `/portraits/${n.id}.jpg`);
        preloadPortrait(url, onAnyLoad, onAnyLoad);
      });
      index += 10;
      if (index < secondary.length) {
        timerId = setTimeout(loadNextBatch, 120);
      }
    };

    timerId = setTimeout(loadNextBatch, 80);

    return () => {
      mounted = false;
      if (timerId) clearTimeout(timerId);
      if (portraitFlushTimerRef.current) {
        clearTimeout(portraitFlushTimerRef.current);
        portraitFlushTimerRef.current = null;
      }
    };
  }, [nodes, notifyLoaded]);

  // Configure D3 anti-collision forces, island clustering attractors, and generous repulsion
  const applyForces = React.useCallback(
    (fg: any, multiplier: number, activeClusters: ClusterComputationResult) => {
      if (!fg) return;

      // 1. Remove default center force so it doesn't drag nodes into central clump
      fg.d3Force('center', null);

      // 2. Anti-collision barrier: collision radius calculated with node radius + label padding
      const collisionRadius = (node: any) => {
        const size = getNodeRadius(node.val, node.importanceScore);
        const isAnchor = (node.importanceScore && node.importanceScore >= 90) || false;
        const basePadding = isAnchor ? 52 : 44;
        return size + basePadding * multiplier;
      };

      fg.d3Force('collide', forceCollide().radius(collisionRadius).iterations(2));

      // 3. Generous repulsion charge
      fg.d3Force(
        'charge',
        forceManyBody()
          .strength(-750 * multiplier)
          .distanceMax(2600 * multiplier)
      );

      const isClustered =
        activeClusters.mode !== 'chronological' && activeClusters.clusters.length > 0;

      // 4. Link distance & inter-cluster tension
      const linkForce = fg.d3Force('link');
      if (linkForce) {
        linkForce.distance(135 * multiplier);
        if (typeof linkForce.strength === 'function') {
          if (isClustered) {
            linkForce.strength((link: any) => {
              const sId = typeof link.source === 'object' ? link.source.id : link.source;
              const tId = typeof link.target === 'object' ? link.target.id : link.target;
              const cS = activeClusters.nodeToClusterId.get(sId);
              const cT = activeClusters.nodeToClusterId.get(tId);
              return cS && cS === cT ? 0.35 : 0.035;
            });
          } else {
            // Default D3 inverse-degree link strength
            linkForce.strength((link: any) => {
              const sDeg = Math.max(1, link.source?.index !== undefined ? 4 : 4);
              return 1 / sDeg;
            });
          }
        }
      }

      if (isClustered) {
        // 5a. Pull each node smoothly toward its assigned territory centroid
        fg.d3Force(
          'x',
          forceX((node: any) => {
            const cId = activeClusters.nodeToClusterId.get(node.id);
            const cluster = cId ? activeClusters.clusterById.get(cId) : undefined;
            return cluster ? cluster.centroid.x : 0;
          }).strength((node: any) => (node.type === 'concept' ? 0.18 : 0.24))
        );

        fg.d3Force(
          'y',
          forceY((node: any) => {
            const cId = activeClusters.nodeToClusterId.get(node.id);
            const cluster = cId ? activeClusters.clusterById.get(cId) : undefined;
            return cluster ? cluster.centroid.y : 0;
          }).strength((node: any) => (node.type === 'concept' ? 0.18 : 0.24))
        );
      } else {
        // 5b. Gentle chronological guidance along X (strength 0.05 rather than rigid 0.15)
        const minYear = -650;
        const totalSpan = 2020 - minYear;
        fg.d3Force(
          'x',
          forceX((node: any) => {
            const year = typeof node.year === 'number' ? node.year : 1500;
            const norm = Math.max(0, Math.min(1, (year - minYear) / totalSpan));
            return (norm - 0.5) * 3400;
          }).strength(0.05)
        );

        // 6. Gentle vertical centering allowing full 2D expansion
        fg.d3Force('y', forceY(0).strength(0.015));
      }

      // Reheat simulation so D3 physics actively positions nodes into new spread
      fg.d3ReheatSimulation();
    },
    []
  );

  // Ensure forces are applied on mount and whenever graphData, spacingMultiplier, or clustering changes
  useEffect(() => {
    let animId: number;
    let cancelled = false;

    const configureForces = () => {
      if (cancelled) return;
      if (fgRef.current) {
        hasConfiguredForcesRef.current = true;
        // Physical node coordinate expansion/contraction for instant responsiveness
        const prevMultiplier = prevSpacingMultiplierRef.current;
        if (prevMultiplier && prevMultiplier !== spacingMultiplier && graphData?.nodes) {
          const ratio = spacingMultiplier / prevMultiplier;
          graphData.nodes.forEach((n: any) => {
            if (typeof n.x === 'number') n.x *= ratio;
            if (typeof n.y === 'number') n.y *= ratio;
          });
        }
        prevSpacingMultiplierRef.current = spacingMultiplier;
        applyForces(fgRef.current, spacingMultiplier, clusterResult);
      } else {
        animId = requestAnimationFrame(configureForces);
      }
    };

    configureForces();
    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
    };
  }, [graphData, spacingMultiplier, clusterResult, applyForces]);

  // Fit viewport gracefully when switching clustering modes or k
  const clusteringSignature = `${clusteringConfig.mode}:${clusteringConfig.k}:${clusteringConfig.kmeansDimensions.join(',')}:${clusteringConfig.separateBridges}:${clusteringConfig.timeGrouping}`;
  const prevClusteringSignatureRef = useRef<string>(clusteringSignature);
  useEffect(() => {
    if (prevClusteringSignatureRef.current === clusteringSignature) return;
    prevClusteringSignatureRef.current = clusteringSignature;
    setFocusedClusterId(null);
    if (selectedNodeId || selectedEdgeId) return;

    const timer = setTimeout(() => {
      if (fgRef.current) {
        fgRef.current.zoomToFit(prefersReducedMotion ? 0 : 700, 110);
      }
    }, 520);
    return () => clearTimeout(timer);
  }, [clusteringSignature, prefersReducedMotion, selectedNodeId, selectedEdgeId]);

  // Initial camera fit once nodes settle into their spacious layout
  useEffect(() => {
    const timer = setTimeout(() => {
      if (fgRef.current && !hasInitialFitRef.current && !selectedNodeId && !selectedEdgeId) {
        fgRef.current.zoomToFit(prefersReducedMotion ? 0 : 700, 100);
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [prefersReducedMotion, selectedNodeId, selectedEdgeId]);

  // When selectedNodeId changes, center camera on it with viewport-aware framing (avoiding drawer occlusion)
  useEffect(() => {
    if (!selectedNodeId) return;

    let animId: number;
    let cancelled = false;

    const centerCamera = (animDuration?: number) => {
      if (cancelled || !fgRef.current || !selectedNodeId) return;

      const liveNodes = fgRef.current.graphData?.()?.nodes;
      const liveNode = liveNodes?.find((n: any) => n.id === selectedNodeId);
      const cachedPos = nodeCoordinatesRef.current.get(selectedNodeId);
      const propNode = stabilizedNodes.find((n) => n.id === selectedNodeId) || nodes.find((n) => n.id === selectedNodeId);

      const targetX = liveNode?.x ?? cachedPos?.x ?? propNode?.x;
      const targetY = liveNode?.y ?? cachedPos?.y ?? propNode?.y;

      if (
        typeof targetX === 'number' &&
        typeof targetY === 'number' &&
        Number.isFinite(targetX) &&
        Number.isFinite(targetY)
      ) {
        hasInitialFitRef.current = true;
        const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
        const isTablet = typeof window !== 'undefined' && window.innerWidth >= 640 && window.innerWidth < 1024;
        const drawerWidth = isDesktop ? 600 : isTablet ? 540 : 0;
        const targetZoom = 2.0;
        const offsetX = (drawerWidth / 2) / targetZoom;
        const duration = animDuration !== undefined ? animDuration : (prefersReducedMotion ? 0 : 800);

        const node = { x: targetX, y: targetY };
        fgRef.current.centerAt(node.x + offsetX, node.y, duration);
        fgRef.current.zoom(targetZoom, duration);
      }
    };

    const attemptCenter = () => {
      if (cancelled) return;
      if (fgRef.current) {
        centerCamera();
      } else {
        animId = requestAnimationFrame(attemptCenter);
      }
    };

    attemptCenter();

    // Re-align after physics engine simulation ticks and drawer transition progress
    const timer1 = setTimeout(() => centerCamera(prefersReducedMotion ? 0 : 350), 250);
    const timer2 = setTimeout(() => centerCamera(0), 600);

    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
      clearTimeout(timer1);
      clearTimeout(timer2);
    };
  }, [selectedNodeId, stabilizedNodes, nodes, prefersReducedMotion]);

  const selectedEdgeEndpoints = useMemo(() => {
    if (!selectedEdgeId) return null;
    const parts = selectedEdgeId.split('--');
    if (parts.length >= 2) {
      return { source: parts[0], target: parts.slice(1).join('--') };
    }
    return null;
  }, [selectedEdgeId]);

  // When selectedEdgeId changes, center and zoom camera on the connection between source and target with viewport-aware framing
  useEffect(() => {
    if (!selectedEdgeId || !selectedEdgeEndpoints) return;

    let animId: number;
    let cancelled = false;

    const centerOnEdge = (animDuration?: number) => {
      if (cancelled || !fgRef.current) return;
      const liveNodes = fgRef.current?.graphData?.()?.nodes;
      const srcLive = liveNodes?.find((n: any) => n.id === selectedEdgeEndpoints.source);
      const tgtLive = liveNodes?.find((n: any) => n.id === selectedEdgeEndpoints.target);
      const srcCached = nodeCoordinatesRef.current.get(selectedEdgeEndpoints.source);
      const tgtCached = nodeCoordinatesRef.current.get(selectedEdgeEndpoints.target);
      const srcProp = stabilizedNodes.find((n) => n.id === selectedEdgeEndpoints.source) || nodes.find((n) => n.id === selectedEdgeEndpoints.source);
      const tgtProp = stabilizedNodes.find((n) => n.id === selectedEdgeEndpoints.target) || nodes.find((n) => n.id === selectedEdgeEndpoints.target);

      const srcX = srcLive?.x ?? srcCached?.x ?? srcProp?.x;
      const srcY = srcLive?.y ?? srcCached?.y ?? srcProp?.y;
      const tgtX = tgtLive?.x ?? tgtCached?.x ?? tgtProp?.x;
      const tgtY = tgtLive?.y ?? tgtCached?.y ?? tgtProp?.y;

      if (
        typeof srcX === 'number' &&
        typeof srcY === 'number' &&
        typeof tgtX === 'number' &&
        typeof tgtY === 'number' &&
        Number.isFinite(srcX) &&
        Number.isFinite(srcY) &&
        Number.isFinite(tgtX) &&
        Number.isFinite(tgtY)
      ) {
        const midX = (srcX + tgtX) / 2;
        const midY = (srcY + tgtY) / 2;
        hasInitialFitRef.current = true;
        const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
        const isTablet = typeof window !== 'undefined' && window.innerWidth >= 640 && window.innerWidth < 1024;
        const drawerWidth = isDesktop ? 620 : isTablet ? 560 : 0;
        const targetZoom = 2.5;
        const offsetX = (drawerWidth / 2) / targetZoom;
        const duration = animDuration !== undefined ? animDuration : (prefersReducedMotion ? 0 : 800);

        fgRef.current.centerAt(midX + offsetX, midY, duration);
        fgRef.current.zoom(targetZoom, duration);
      }
    };

    const attemptCenter = () => {
      if (cancelled) return;
      if (fgRef.current) {
        centerOnEdge();
      } else {
        animId = requestAnimationFrame(attemptCenter);
      }
    };

    attemptCenter();

    const t1 = setTimeout(() => centerOnEdge(prefersReducedMotion ? 0 : 350), 200);
    const t2 = setTimeout(() => centerOnEdge(0), 600);
    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [selectedEdgeId, selectedEdgeEndpoints, stabilizedNodes, nodes, prefersReducedMotion]);

  const pathNodeSet = useMemo(() => new Set(highlightedPathNodes), [highlightedPathNodes]);
  const isPathActive = pathNodeSet.size > 0;
  const isLight = resolvedTheme === 'light';

  // Compute set of directed and undirected hop keys in the sequential lineage
  const pathEdgeKeySet = useMemo(() => {
    const set = new Set<string>();
    for (let i = 0; i < highlightedPathNodes.length - 1; i++) {
      const a = highlightedPathNodes[i];
      const b = highlightedPathNodes[i + 1];
      set.add(`${a}->${b}`);
      set.add(`${b}->${a}`);
    }
    return set;
  }, [highlightedPathNodes]);

  const isLinkInPath = useCallback(
    (srcId: string, tgtId: string) => {
      if (!isPathActive) return false;
      if (pathEdgeKeySet.size > 0) {
        return pathEdgeKeySet.has(`${srcId}->${tgtId}`) || pathEdgeKeySet.has(`${tgtId}->${srcId}`);
      }
      return pathNodeSet.has(srcId) && pathNodeSet.has(tgtId);
    },
    [isPathActive, pathEdgeKeySet, pathNodeSet]
  );

  const pathEdgeTypes = useMemo(() => {
    if (!isPathActive) return [];
    const types = new Set<string>();
    links.forEach((l: any) => {
      const srcId = typeof l.source === 'object' ? l.source.id : l.source;
      const tgtId = typeof l.target === 'object' ? l.target.id : l.target;
      if (isLinkInPath(srcId, tgtId) && l.type) {
        types.add(l.type);
      }
    });
    return Array.from(types);
  }, [isPathActive, links, isLinkInPath]);

  // Zoom and Spacing controls
  const handleZoomIn = () => {
    if (fgRef.current) fgRef.current.zoom(fgRef.current.zoom() * 1.3, prefersReducedMotion ? 0 : 400);
  };
  const handleZoomOut = () => {
    if (fgRef.current) fgRef.current.zoom(fgRef.current.zoom() / 1.3, prefersReducedMotion ? 0 : 400);
  };
  const handleFit = () => {
    if (fgRef.current) fgRef.current.zoomToFit(prefersReducedMotion ? 0 : 600, 100);
  };
  const toggleSpacing = () => {
    setSpacingMultiplier((prev) => {
      if (prev >= 2.4) return 1.4;
      return Number((prev + 0.5).toFixed(1)); // 1.4 -> 1.9 -> 2.4 -> 1.4
    });
  };

  // Node drawing on Canvas with Distinct Shapes, Pre-Clipped Sprites, Viewport Culling, and LOD
  const paintNode = useCallback(
    (node: any, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const isSelected = node.id === selectedNodeId;
      const isHovered = hoveredNode?.id === node.id;
      const isOnPath = pathNodeSet.has(node.id);
      const isEdgeEndpoint = Boolean(
        selectedEdgeEndpoints &&
        (node.id === selectedEdgeEndpoints.source || node.id === selectedEdgeEndpoints.target)
      );

      const size = getNodeRadius(node.val, node.importanceScore);

      // Viewport culling: skip off-screen nodes (keep focused/path nodes always eligible)
      if (
        !isSelected &&
        !isEdgeEndpoint &&
        !isOnPath &&
        !isHovered &&
        !isNodeVisibleInViewport(node.x, node.y, size + 24, viewportBoundsRef.current)
      ) {
        return;
      }

      // Dimming logic
      let alpha = 1;
      if (isPathActive && !isOnPath) {
        alpha = 0.12;
      } else if (selectedEdgeId && !isEdgeEndpoint) {
        alpha = 0.12;
      } else if (hoveredNode && !isSelected && !isHovered && !isEdgeEndpoint) {
        alpha = 0.35;
      }

      const isPrimaryThinker = node.importanceScore && node.importanceScore >= 95;
      const simpleLod = isSimpleLod(globalScale) && !isSelected && !isEdgeEndpoint && !isOnPath && !isHovered;

      ctx.save();
      ctx.globalAlpha = alpha;

      // 1. Outer halo for selected, path, edge endpoints, high-centrality thinkers, or interdisciplinary bridge figures
      if (!simpleLod && (isSelected || isEdgeEndpoint || isOnPath || isPrimaryThinker || node.isInterdisciplinary)) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, size + (isEdgeEndpoint ? 8 : node.isInterdisciplinary ? 7 : 6), 0, 2 * Math.PI, false);
        ctx.fillStyle = isLight
          ? isSelected || isOnPath || isEdgeEndpoint
            ? 'rgba(180, 83, 9, 0.45)'
            : node.isInterdisciplinary
            ? 'rgba(13, 148, 136, 0.25)'
            : 'rgba(215, 185, 130, 0.25)'
          : isSelected || isOnPath || isEdgeEndpoint
          ? 'rgba(245, 158, 11, 0.55)'
          : node.isInterdisciplinary
          ? 'rgba(45, 212, 191, 0.35)'
          : 'rgba(197, 155, 39, 0.25)';
        ctx.fill();

        if (node.isInterdisciplinary) {
          ctx.strokeStyle = isLight ? 'rgba(13, 148, 136, 0.6)' : 'rgba(45, 212, 191, 0.7)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 2]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // 2. Node Shape: Distinct geometry for Thinker (Circle with Portrait Sprite) vs Concept (Diamond)
      if (node.type === 'concept') {
        const boxSize = size * 1.25;
        ctx.save();
        ctx.translate(node.x, node.y);
        ctx.rotate(Math.PI / 4); // 45-degree diamond lozenge

        ctx.beginPath();
        ctx.roundRect(-boxSize / 2, -boxSize / 2, boxSize, boxSize, 4);
        ctx.fillStyle = node.color || '#2a9d8f';
        ctx.fill();

        if (!simpleLod) {
          ctx.lineWidth = isSelected ? 2.5 : 1.5;
          ctx.strokeStyle = isSelected
            ? isLight ? '#9a6f14' : '#fef08a'
            : isLight ? '#3d3328' : '#ffffff';
          ctx.stroke();
        }

        ctx.restore();

        if (!simpleLod) {
          // Draw concept emblem '✦' in center
          const iconSize = Math.max(10, size * 0.65);
          ctx.font = `bold ${iconSize}px serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff';
          ctx.fillText('✦', node.x, node.y);
        }
      } else {
        const portraitUrl = getAssetUrl(node.imageUrl || `/portraits/${node.id}.jpg`);
        let cached = getPortraitFromCache(portraitUrl);

        if (cached === undefined && typeof window !== 'undefined') {
          preloadPortrait(portraitUrl, notifyLoaded, notifyLoaded);
          cached = getPortraitFromCache(portraitUrl);
        }

        const sprite = simpleLod ? null : getPortraitSprite(portraitUrl, cached);

        drawPortraitMedallion(ctx, node, cached, {
          isSelected: isSelected || isEdgeEndpoint,
          isPrimaryThinker: !!isPrimaryThinker,
          isLight,
          size,
          sprite,
          lodSimple: simpleLod,
        });
      }

      // Draw exploration beacon rings or citadel ramparts when cartography mode is active
      if (isExplorationActive && !simpleLod) {
        drawCartographicBeacon(ctx, node, size, isLight, globalScale);
      }

      // 3. Node Label: Tiered visibility to keep overview clean like a celestial atlas
      const isAnchorThinker = (node.importanceScore && node.importanceScore >= 95) || false;
      const isSecondaryThinker = (node.importanceScore && node.importanceScore >= 90) || false;
      const shouldDrawLabel =
        isSelected ||
        isEdgeEndpoint ||
        isOnPath ||
        isHovered ||
        globalScale >= 1.8 ||
        (globalScale >= 1.25 && isSecondaryThinker) ||
        isAnchorThinker;

      if (shouldDrawLabel) {
        const fontSize = Math.max(10.5 / globalScale, 3.8);
        const fontWeight: 'bold' | 'normal' = isSelected || isEdgeEndpoint || isOnPath || isAnchorThinker ? 'bold' : 'normal';
        const fontFamily = '"EB Garamond", Georgia, serif';
        ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';

        const explorationPrefix = isExplorationActive && node.exploration?.badgeIcon
          ? `${node.exploration.badgeIcon} `
          : '';
        const labelText = `${explorationPrefix}${node.name}`;
        const textWidth = measureLabelWidthCached(ctx, labelText, fontWeight, fontSize, fontFamily);
        const paddingX = 4;
        const paddingY = 1.5;

        // Subtle translucent label background pill
        ctx.fillStyle = isLight ? 'rgba(255, 253, 250, 0.90)' : 'rgba(18, 16, 13, 0.88)';
        ctx.strokeStyle = isLight ? 'rgba(215, 205, 190, 0.7)' : 'rgba(60, 50, 40, 0.7)';
        ctx.lineWidth = 0.6;

        const rectX = node.x - textWidth / 2 - paddingX;
        const rectY = node.y + size + 2.5;
        const rectW = textWidth + paddingX * 2;
        const rectH = fontSize + paddingY * 2;

        ctx.beginPath();
        ctx.roundRect(rectX, rectY, rectW, rectH, 3);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isSelected || isEdgeEndpoint || isOnPath
          ? isLight ? '#9a6f14' : '#fef08a'
          : isAnchorThinker
          ? isLight ? '#1a1815' : '#f5f2eb'
          : isLight ? '#383228' : '#ded7cb';
        ctx.fillText(labelText, node.x, node.y + size + 3.5);
      }

      ctx.restore();
    },
    [selectedNodeId, selectedEdgeId, selectedEdgeEndpoints, hoveredNode, pathNodeSet, isPathActive, isLight, portraitsLoadedVersion, notifyLoaded, isExplorationActive]
  );

  const renderBackground = React.useCallback(
    (ctx: CanvasRenderingContext2D, globalScale: number) => {
      if (!hasConfiguredForcesRef.current && fgRef.current) {
        hasConfiguredForcesRef.current = true;
        applyForces(fgRef.current, spacingMultiplier, clusterResultRef.current);
      }
      const live = fgRef.current?.graphData?.()?.nodes;
      if (live) {
        for (let i = 0; i < live.length; i++) {
          const n = live[i];
          if (typeof n.x === 'number' && typeof n.y === 'number') {
            nodeCoordinatesRef.current.set(n.id, { x: n.x, y: n.y, vx: n.vx, vy: n.vy });
          }
        }
      }
      viewportBoundsRef.current = drawCartographicGrid(ctx, globalScale, isLight);

      if (clusterResultRef.current.mode !== 'chronological') {
        drawClusterTerritories(ctx, {
          nodes: live || graphData.nodes,
          clusterResult: clusterResultRef.current,
          globalScale,
          isLight,
          viewportBounds: viewportBoundsRef.current,
          focusedClusterId,
        });
      }

      if (isExplorationActive) {
        drawExplorationAtmosphere(ctx, {
          nodes: graphData.nodes,
          globalScale,
          isLight,
          mouseWorldPos: hoveredNode ? { x: hoveredNode.x!, y: hoveredNode.y! } : mouseWorldPosRef.current,
          hoveredNodeId: hoveredNode?.id,
          fogIntensity: 0.75,
          viewportBounds: viewportBoundsRef.current,
        });
      }
    },
    [applyForces, isLight, spacingMultiplier, isExplorationActive, graphData.nodes, hoveredNode, focusedClusterId]
  );

  const renderForegroundAtmosphere = React.useCallback(
    (ctx: CanvasRenderingContext2D, globalScale: number) => {
      if (!isExplorationActive) return;

      drawAmbientParchmentMist(ctx, {
        nodes: graphData.nodes,
        globalScale,
        isLight,
        mouseWorldPos: hoveredNode ? { x: hoveredNode.x!, y: hoveredNode.y! } : mouseWorldPosRef.current,
        hoveredNodeId: hoveredNode?.id,
        selectedNodeId: selectedNodeId || undefined,
        highlightedNodeIds: pathNodeSet,
        fogIntensity: 0.75,
        viewportBounds: viewportBoundsRef.current,
      });
    },
    [isExplorationActive, graphData.nodes, isLight, hoveredNode, selectedNodeId, pathNodeSet]
  );

  // Render classical badge pills directly on active lineage path edges or selected edge
  const paintLinkOverlay = useCallback(
    (link: any, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const srcId = typeof link.source === 'object' ? link.source.id : link.source;
      const tgtId = typeof link.target === 'object' ? link.target.id : link.target;
      const inPath = isLinkInPath(srcId, tgtId);
      const isEdgeSelected =
        Boolean(selectedEdgeId) &&
        (link.id === selectedEdgeId || `${srcId}--${tgtId}` === selectedEdgeId);

      // Render prominent dialectical badge along edges in the active lineage path or if selected
      if (!inPath && !isEdgeSelected) return;

      const start = link.source;
      const end = link.target;
      if (!start || !end || typeof start.x !== 'number' || typeof end.x !== 'number') return;

      let midX = (start.x + end.x) / 2;
      let midY = (start.y + end.y) / 2;

      if (link.__controlPoints && link.__controlPoints.length >= 2) {
        const cpX = link.__controlPoints[0];
        const cpY = link.__controlPoints[1];
        midX = 0.25 * start.x + 0.5 * cpX + 0.25 * end.x;
        midY = 0.25 * start.y + 0.5 * cpY + 0.25 * end.y;
      }

      const cfg = getEdgeTypeConfig(link.type);
      const typeColor = isLight ? cfg.color : cfg.colorDark;
      const text = (link.type || 'INFLUENCED').toUpperCase();

      ctx.save();
      const fontSize = Math.max(8.5 / globalScale, 3.2);
      ctx.font = `bold ${fontSize}px "Cinzel", Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const textMetrics = ctx.measureText(text);
      const textWidth = textMetrics.width;
      const padX = 4.5 / Math.min(globalScale, 1.4);
      const padY = 2 / Math.min(globalScale, 1.4);

      const rectW = textWidth + padX * 2;
      const rectH = fontSize + padY * 2;
      const rectX = midX - rectW / 2;
      const rectY = midY - rectH / 2;

      // Translucent pill background
      ctx.beginPath();
      ctx.roundRect(rectX, rectY, rectW, rectH, 3);
      ctx.fillStyle = isLight ? 'rgba(255, 253, 250, 0.95)' : 'rgba(18, 16, 13, 0.95)';
      ctx.fill();

      // Edge type color border
      ctx.lineWidth = isEdgeSelected ? Math.max(1.8 / globalScale, 1.2) : Math.max(1.2 / globalScale, 0.8);
      ctx.strokeStyle = isEdgeSelected ? (isLight ? '#b45309' : '#fbbf24') : typeColor;
      ctx.stroke();

      // Edge type label text
      ctx.fillStyle = isEdgeSelected ? (isLight ? '#b45309' : '#fbbf24') : typeColor;
      ctx.fillText(text, midX, midY + 0.5 / globalScale);

      ctx.restore();
    },
    [isLight, isLinkInPath, selectedEdgeId]
  );

  const focusedConceptNode = useMemo(() => {
    if (showConcepts || !selectedNodeId) return null;
    return nodes.find((n) => n.id === selectedNodeId && n.type === 'concept') || null;
  }, [showConcepts, selectedNodeId, nodes]);

  const hasLinkOverlay = isPathActive || Boolean(selectedEdgeId);

  const emptyNodeLabel = useCallback(() => '', []);
  const linkCanvasObjectModeAfter = useCallback(() => 'after' as const, []);

  const handleEngineTick = useCallback(() => {
    if (!hasConfiguredForcesRef.current && fgRef.current) {
      hasConfiguredForcesRef.current = true;
      applyForces(fgRef.current, spacingMultiplier, clusterResultRef.current);
    }
    const live = fgRef.current?.graphData?.()?.nodes;
    if (live) {
      for (let i = 0; i < live.length; i++) {
        const n = live[i];
        if (typeof n.x === 'number' && typeof n.y === 'number') {
          nodeCoordinatesRef.current.set(n.id, { x: n.x, y: n.y, vx: n.vx, vy: n.vy });
        }
      }
    }
  }, [applyForces, spacingMultiplier]);

  const handleFocusCluster = useCallback(
    (clusterId: string) => {
      setFocusedClusterId(clusterId);
      const cluster = clusterResultRef.current.clusterById.get(clusterId);
      if (!cluster || !fgRef.current) return;

      const liveNodes = fgRef.current.graphData?.()?.nodes || graphData.nodes;
      const memberSet = new Set(cluster.nodeIds);
      const memberCoords = liveNodes
        .filter((n: any) => memberSet.has(n.id) && typeof n.x === 'number' && typeof n.y === 'number')
        .map((n: any) => ({ x: n.x as number, y: n.y as number }));

      if (memberCoords.length === 0) {
        fgRef.current.centerAt(cluster.centroid.x, cluster.centroid.y, prefersReducedMotion ? 0 : 700);
        fgRef.current.zoom(0.9, prefersReducedMotion ? 0 : 700);
        return;
      }

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of memberCoords) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }

      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const spanX = Math.max(240, maxX - minX + 260);
      const spanY = Math.max(240, maxY - minY + 260);
      const scaleX = dimensions.width / spanX;
      const scaleY = dimensions.height / spanY;
      const targetZoom = Math.max(0.25, Math.min(1.6, Math.min(scaleX, scaleY) * 0.88));
      const duration = prefersReducedMotion ? 0 : 700;

      fgRef.current.centerAt(cx, cy, duration);
      fgRef.current.zoom(targetZoom, duration);
    },
    [graphData.nodes, dimensions.width, dimensions.height, prefersReducedMotion]
  );

  const getLinkLabelHtml = useCallback(
    (link: any) => {
      const cfg = getEdgeTypeConfig(link.type);
      const typeColor = isLight ? cfg.color : cfg.colorDark;
      const bg = isLight ? 'rgba(247,243,234,0.97)' : 'rgba(20,18,15,0.96)';
      const border = isLight ? 'rgba(215,205,190,0.9)' : 'rgba(229,185,76,0.35)';
      const textMain = isLight ? '#1a1815' : '#f5f2eb';
      const textSub = isLight ? '#524b42' : '#cfc7b8';
      const safeType = escapeHtml(link.type || 'INFLUENCED');
      const safeLabel = escapeHtml(link.label || '');
      return `<div style="padding: 7px 11px; background: ${bg}; border: 1px solid ${border}; border-radius: 9px; font-family: 'EB Garamond', Georgia, serif; font-size: 12px; color: ${textMain}; box-shadow: 0 4px 16px rgba(0,0,0,0.3); max-width: 280px; pointer-events: none;">
            <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 3px;">
              <span style="font-weight: 700; text-transform: uppercase; font-family: monospace; font-size: 10px; color: ${typeColor}; letter-spacing: 0.06em;">
                ${safeType}
              </span>
            </div>
            <div style="font-size: 11px; line-height: 1.4; color: ${textSub};">
              ${safeLabel}
            </div>
            <div style="margin-top: 5px; padding-top: 4px; border-top: 1px dashed ${border}; font-size: 10px; color: ${typeColor}; font-weight: 600;">
              Click edge to inspect Academic Proof &rarr;
            </div>
          </div>`;
    },
    [isLight]
  );

  const getLinkDirectionalArrowLength = useCallback(
    (link: any) => {
      const srcId = typeof link.source === 'object' ? link.source.id : link.source;
      const tgtId = typeof link.target === 'object' ? link.target.id : link.target;
      const isEdgeSelected =
        Boolean(selectedEdgeId) &&
        (link.id === selectedEdgeId || `${srcId}--${tgtId}` === selectedEdgeId);
      if (isEdgeSelected) return 11.0;
      const isConnectedToFocus =
        selectedNodeId === srcId ||
        selectedNodeId === tgtId ||
        hoveredNode?.id === srcId ||
        hoveredNode?.id === tgtId;
      const inPath = isLinkInPath(srcId, tgtId);
      return getArrowLength(isConnectedToFocus, inPath, isPathActive);
    },
    [selectedEdgeId, selectedNodeId, hoveredNode, isLinkInPath, isPathActive]
  );

  const getLinkDirectionalArrowColor = useCallback(
    (link: any) => {
      const srcId = typeof link.source === 'object' ? link.source.id : link.source;
      const tgtId = typeof link.target === 'object' ? link.target.id : link.target;
      const isEdgeSelected =
        Boolean(selectedEdgeId) &&
        (link.id === selectedEdgeId || `${srcId}--${tgtId}` === selectedEdgeId);
      if (isEdgeSelected) return isLight ? '#b45309' : '#fbbf24';
      const isConnectedToFocus =
        selectedNodeId === srcId ||
        selectedNodeId === tgtId ||
        hoveredNode?.id === srcId ||
        hoveredNode?.id === tgtId;
      const inPath = isLinkInPath(srcId, tgtId);
      const isDimmed = (selectedNodeId || hoveredNode || selectedEdgeId) && !isConnectedToFocus && !inPath && !isEdgeSelected;
      return getArrowColor(link.type, isLight, isConnectedToFocus, !!isDimmed, inPath, isPathActive);
    },
    [selectedEdgeId, selectedNodeId, hoveredNode, isLight, isLinkInPath, isPathActive]
  );

  const getLinkDashPattern = useCallback(
    (link: any) => {
      const srcId = typeof link.source === 'object' ? link.source.id : link.source;
      const tgtId = typeof link.target === 'object' ? link.target.id : link.target;
      const inPath = isLinkInPath(srcId, tgtId);
      return getLinkLineDash(link.type, inPath, isPathActive);
    },
    [isLinkInPath, isPathActive]
  );

  const getLinkStrokeColor = useCallback(
    (link: any) => {
      const srcId = typeof link.source === 'object' ? link.source.id : link.source;
      const tgtId = typeof link.target === 'object' ? link.target.id : link.target;
      const isEdgeSelected =
        Boolean(selectedEdgeId) &&
        (link.id === selectedEdgeId || `${srcId}--${tgtId}` === selectedEdgeId);
      if (isEdgeSelected) return isLight ? '#b45309' : '#fbbf24';
      const inPath = isLinkInPath(srcId, tgtId);
      const isConnectedToFocus =
        selectedNodeId === srcId ||
        selectedNodeId === tgtId ||
        hoveredNode?.id === srcId ||
        hoveredNode?.id === tgtId;
      const isDimmed = (selectedNodeId || hoveredNode || selectedEdgeId) && !isConnectedToFocus && !inPath;
      return getLinkColor(link.type, isLight, isConnectedToFocus, !!isDimmed, inPath, isPathActive);
    },
    [selectedEdgeId, selectedNodeId, hoveredNode, isLight, isLinkInPath, isPathActive]
  );

  const getLinkStrokeWidth = useCallback(
    (link: any) => {
      const srcId = typeof link.source === 'object' ? link.source.id : link.source;
      const tgtId = typeof link.target === 'object' ? link.target.id : link.target;
      const isEdgeSelected =
        Boolean(selectedEdgeId) &&
        (link.id === selectedEdgeId || `${srcId}--${tgtId}` === selectedEdgeId);
      if (isEdgeSelected) return 5.5;
      const inPath = isLinkInPath(srcId, tgtId);
      const isConnectedToFocus =
        selectedNodeId === srcId ||
        selectedNodeId === tgtId ||
        hoveredNode?.id === srcId ||
        hoveredNode?.id === tgtId;
      return getLinkWidth(link.strength, isConnectedToFocus, inPath, isPathActive);
    },
    [selectedEdgeId, selectedNodeId, hoveredNode, isLinkInPath, isPathActive]
  );

  const paintNodePointerArea = useCallback((node: any, color: string, ctx: CanvasRenderingContext2D) => {
    const size = getNodeRadius(node.val, node.importanceScore);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(node.x, node.y, size, 0, 2 * Math.PI, false);
    ctx.fill();
  }, []);

  const handleLinkPointerAreaPaint = useCallback(
    (link: any, color: string, ctx: CanvasRenderingContext2D) => {
      const src = link.source;
      const tgt = link.target;
      if (!src || !tgt || typeof src.x !== 'number' || typeof tgt.x !== 'number') return;
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 16; // Generous 16px transparent hit area buffer for effortless interaction
      const controlPoints = link.__controlPoints;
      if (controlPoints && controlPoints.length >= 2) {
        ctx.moveTo(src.x, src.y);
        ctx.quadraticCurveTo(controlPoints[0], controlPoints[1], tgt.x, tgt.y);
        ctx.stroke();
      } else {
        const dx = tgt.x - src.x;
        const dy = tgt.y - src.y;
        const l = Math.hypot(dx, dy);
        if (l > 0) {
          const curvature = 0.12;
          // Correct control point geometry to match force-graph's visible curve (not inverted)
          const cx = (src.x + tgt.x) / 2 + (dy / l) * l * curvature;
          const cy = (src.y + tgt.y) / 2 - (dx / l) * l * curvature;
          ctx.moveTo(src.x, src.y);
          ctx.quadraticCurveTo(cx, cy, tgt.x, tgt.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    },
    []
  );

  const handleNodeClick = useCallback(
    (node: any) => {
      onSelectNode(node.id);
      onSelectEdge?.(null);
    },
    [onSelectNode, onSelectEdge]
  );

  const handleLinkClick = useCallback(
    (link: any) => {
      const srcId = typeof link.source === 'object' ? link.source.id : link.source;
      const tgtId = typeof link.target === 'object' ? link.target.id : link.target;
      const edgeId = link.id || `${srcId}--${tgtId}`;
      onSelectEdge?.(edgeId);
    },
    [onSelectEdge]
  );

  const handleBackgroundClick = useCallback(() => {
    onSelectNode(null);
    onSelectEdge?.(null);
  }, [onSelectNode, onSelectEdge]);

  const handleNodeHover = useCallback((node: any) => {
    const nextId = node?.id ?? null;
    if (hoveredNodeIdRef.current === nextId) return;
    hoveredNodeIdRef.current = nextId;
    setHoveredNode(node || null);
    if (node && fgRef.current && typeof node.x === 'number' && typeof node.y === 'number') {
      const coords = fgRef.current.graph2ScreenCoords(node.x, node.y);
      setHoverPosition(coords);
    } else {
      setHoverPosition(null);
    }
  }, []);

  const handleEngineStop = useCallback(() => {
    if (!hasInitialFitRef.current && !selectedEdgeId && !selectedNodeId && fgRef.current) {
      fgRef.current.zoomToFit(prefersReducedMotion ? 0 : 700, 100);
      hasInitialFitRef.current = true;
    }
  }, [selectedEdgeId, selectedNodeId, prefersReducedMotion]);

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="relative w-full h-full overflow-hidden bg-[var(--bg-main)] font-serif"
    >
      {/* Top Floating Filter Bar (Unified Canvas Dock) */}
      <div className="absolute top-4 left-4 z-20 flex flex-wrap items-center gap-2 max-w-[calc(100%-32px)] pointer-events-auto">
        {/* Chronological Era Filter */}
        <EpochNavigator
          eras={eras}
          selectedEraId={selectedEraId}
          onSelectEra={onSelectEra}
          isolateEra={isolateEra}
          onToggleIsolateEra={onToggleIsolateEra}
        />

        {/* Unified Layers & Viewing Controls */}
        <GraphLayersMenu
          showConcepts={showConcepts}
          onToggleConcepts={onToggleConcepts}
          selectedBranch={selectedBranch}
          onSelectBranch={onSelectBranch}
          selectedDomain={selectedDomain}
          onSelectDomain={onSelectDomain}
          interdisciplinaryOnly={interdisciplinaryOnly}
          onToggleInterdisciplinaryOnly={onToggleInterdisciplinaryOnly}
          spacingMultiplier={spacingMultiplier}
          onSetSpacingMultiplier={setSpacingMultiplier}
          isConceptSpotlighted={Boolean(focusedConceptNode)}
          focusedConceptTitle={focusedConceptNode?.name}
          clusteringConfig={clusteringConfig}
          onChangeClusteringConfig={handleClusteringChange}
          clusters={clusterResult.clusters}
          focusedClusterId={focusedClusterId}
          onFocusCluster={handleFocusCluster}
        />

        {/* Cartography of Thought: Fog of War & Methodology Lens */}
        <ExplorationHud
          nodes={nodes}
          isExplorationMode={isExplorationActive}
          onToggleExplorationMode={toggleExploration}
          explorationFilter={currentExplorationFilter}
          onSelectExplorationFilter={setExplorationFilter}
          onSelectBranch={onSelectBranch}
          methodology={methodology}
          onSelectMethodology={onSelectMethodology}
        />

        {/* Active Path Alert */}
        {isPathActive && (
          <div className="flex items-center gap-2 px-3 py-1.5 bg-[var(--bg-card)]/90 border border-[var(--gold-border)] rounded-xl text-xs backdrop-blur-md shadow-lg">
            <span className="text-[var(--gold-accent)] font-semibold flex items-center gap-1.5">
              <span>✦</span> Lineage: {highlightedPathNodes.length} Thinkers
            </span>
            {pathEdgeTypes.length > 0 && (
              <div className="hidden sm:flex items-center gap-1.5 pl-1.5 border-l border-[var(--border-main)]">
                {pathEdgeTypes.map((t) => {
                  const c = getEdgeTypeConfig(t);
                  return (
                    <span
                      key={t}
                      className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border ${c.badgeClass}`}
                      title={c.label}
                    >
                      {t}
                    </span>
                  );
                })}
              </div>
            )}
            <button
              onClick={onClearPath}
              className="text-[var(--text-dim)] hover:text-[var(--text-main)] font-bold ml-1 text-xs"
              title="Clear Highlight"
            >
              &times;
            </button>
          </div>
        )}
      </div>

      {/* Floating Canvas Controls (Bottom-Right, non-colliding cluster) */}
      <div className="absolute bottom-6 right-6 z-20 flex flex-col gap-1.5 bg-[var(--bg-card)]/90 border border-[var(--border-main)] p-1.5 rounded-2xl backdrop-blur-md shadow-xl text-[var(--text-main)]">
        <button
          onClick={handleZoomIn}
          className="p-2 hover:text-[var(--gold-accent)] hover:bg-[var(--bg-hover)] rounded-xl transition"
          title="Zoom In"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          onClick={handleZoomOut}
          className="p-2 hover:text-[var(--gold-accent)] hover:bg-[var(--bg-hover)] rounded-xl transition"
          title="Zoom Out"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          onClick={handleFit}
          className="p-2 hover:text-[var(--gold-accent)] hover:bg-[var(--bg-hover)] rounded-xl transition"
          title="Fit Constellation to View"
        >
          <Maximize2 className="w-4 h-4" />
        </button>
      </div>

      {/* 2D Force Directed Graph Canvas */}
      <ForceGraph2D
        ref={fgRef}
        autoPauseRedraw={!isExplorationActive}
        width={dimensions.width}
        height={dimensions.height}
        backgroundColor="rgba(0,0,0,0)"
        graphData={graphData}
        onEngineTick={handleEngineTick}
        onRenderFramePre={renderBackground}
        onRenderFramePost={renderForegroundAtmosphere}
        nodeId="id"
        nodeLabel={emptyNodeLabel}
        nodeCanvasObject={paintNode}
        linkLabel={getLinkLabelHtml}
        linkDirectionalArrowLength={getLinkDirectionalArrowLength}
        linkDirectionalArrowRelPos={ARROW_REL_POS}
        linkDirectionalArrowColor={getLinkDirectionalArrowColor}
        linkLineDash={getLinkDashPattern}
        linkCurvature={0.12}
        linkColor={getLinkStrokeColor}
        linkWidth={getLinkStrokeWidth}
        linkCanvasObjectMode={hasLinkOverlay ? linkCanvasObjectModeAfter : undefined}
        linkCanvasObject={hasLinkOverlay ? paintLinkOverlay : undefined}
        nodePointerAreaPaint={paintNodePointerArea}
        linkPointerAreaPaint={handleLinkPointerAreaPaint}
        onNodeClick={handleNodeClick}
        onLinkClick={handleLinkClick}
        onBackgroundClick={handleBackgroundClick}
        onNodeHover={handleNodeHover}
        warmupTicks={30}
        cooldownTicks={100}
        cooldownTime={2500}
        onEngineStop={handleEngineStop}
        d3AlphaDecay={0.03}
        d3VelocityDecay={0.35}
        enableNodeDrag={true}
      />

      {/* Floating Hover Card */}
      {hoveredNode && hoverPosition && (
        <HoverNodeCard node={hoveredNode} position={hoverPosition} />
      )}
    </div>
  );
}
