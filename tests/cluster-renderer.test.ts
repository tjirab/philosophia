import { describe, it, expect, vi } from 'vitest';
import {
  computeConvexHull,
  drawClusterTerritories,
  expandHullPoints,
  hexToRgba,
} from '../src/lib/graph/cluster-renderer';
import { ClusterComputationResult, VisualNode } from '../src/lib/types';

function createMockCanvasCtx() {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'top',
  } as unknown as CanvasRenderingContext2D;
}

describe('Cartographic Territory Hull Renderer', () => {
  it('converts hex colors to rgba strings with fallback for malformed input', () => {
    expect(hexToRgba('#2563eb', 0.5)).toBe('rgba(37, 99, 235, 0.5)');
    expect(hexToRgba('invalid', 0.3)).toBe('rgba(180, 140, 70, 0.3)');
    expect(hexToRgba('#zzzzzz', 0.2)).toBe('rgba(180, 140, 70, 0.2)');
  });

  it('computes 2D convex hull accurately and handles collinear & singleton points', () => {
    expect(computeConvexHull([])).toEqual([]);
    expect(computeConvexHull([{ x: 10, y: 20 }])).toEqual([{ x: 10, y: 20 }]);

    // Square + interior point -> 4 hull corners
    const hull = computeConvexHull([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
      { x: 50, y: 50 },
      { x: 50, y: 50 }, // duplicate
    ]);
    expect(hull.length).toBe(4);

    // Collinear points reduce to 2 endpoints
    const collinear = computeConvexHull([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 100, y: 0 },
    ]);
    expect(collinear.length).toBe(2);
  });

  it('expands 1-point, 2-point, and multi-point hulls with smooth padding', () => {
    expect(expandHullPoints([], 60)).toEqual([]);

    const single = expandHullPoints([{ x: 0, y: 0 }], 60);
    expect(single.length).toBe(12);

    const pair = expandHullPoints(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      60
    );
    expect(pair.length).toBe(4);

    const tri = expandHullPoints(
      [
        { x: 0, y: 0 },
        { x: 120, y: 0 },
        { x: 60, y: 100 },
      ],
      60
    );
    expect(tri.length).toBe(6);
  });

  it('skips drawing in chronological mode or when clusters list is empty', () => {
    const ctx = createMockCanvasCtx();
    const emptyResult: ClusterComputationResult = {
      mode: 'chronological',
      clusters: [],
      nodeToClusterId: new Map(),
      clusterById: new Map(),
    };
    drawClusterTerritories(ctx, {
      nodes: [],
      clusterResult: emptyResult,
      globalScale: 1,
      isLight: false,
    });
    expect(ctx.save).not.toHaveBeenCalled();
  });

  it('renders cluster territory hulls and banners in light & dark modes and respects viewport culling', () => {
    const ctx = createMockCanvasCtx();
    const nodes: VisualNode[] = [
      {
        id: 'n1',
        name: 'Plato',
        type: 'philosopher',
        eraId: 'classical-greek',
        importanceScore: 99,
        color: '#2563eb',
        summary: '',
        data: {} as any,
        x: 0,
        y: 0,
      },
      {
        id: 'n2',
        name: 'Aristotle',
        type: 'philosopher',
        eraId: 'classical-greek',
        importanceScore: 99,
        color: '#2563eb',
        summary: '',
        data: {} as any,
        x: 120,
        y: 20,
      },
      {
        id: 'n3',
        name: 'Kant',
        type: 'philosopher',
        eraId: 'german-idealism',
        importanceScore: 99,
        color: '#2563eb',
        summary: '',
        data: {} as any,
        x: 50,
        y: 120,
      },
      {
        id: 'n4',
        name: 'Offscreen',
        type: 'philosopher',
        eraId: 'eastern',
        importanceScore: 80,
        color: '#0d9488',
        summary: '',
        data: {} as any,
        x: 9000,
        y: 9000,
      },
    ];

    const clusterResult: ClusterComputationResult = {
      mode: 'region',
      clusters: [
        {
          id: 'western',
          label: 'Western Tradition',
          subtitle: 'Western',
          color: '#2563eb',
          colorDark: '#60a5fa',
          centroid: { x: 56, y: 46 },
          nodeIds: ['n1', 'n2', 'n3'],
          count: 3,
          philosopherCount: 3,
          conceptCount: 0,
        },
        {
          id: 'east-asian',
          label: 'East Asian Tradition',
          subtitle: 'East Asian',
          color: '#0d9488',
          colorDark: '#2dd4bf',
          centroid: { x: 9000, y: 9000 },
          nodeIds: ['n4'],
          count: 1,
          philosopherCount: 1,
          conceptCount: 0,
        },
      ],
      nodeToClusterId: new Map([
        ['n1', 'western'],
        ['n2', 'western'],
        ['n3', 'western'],
        ['n4', 'east-asian'],
      ]),
      clusterById: new Map(),
    };

    // Dark mode with viewport culling excluding (9000, 9000)
    drawClusterTerritories(ctx, {
      nodes,
      clusterResult,
      globalScale: 0.9,
      isLight: false,
      focusedClusterId: 'western',
      viewportBounds: { minX: -500, maxX: 500, minY: -500, maxY: 500 },
    });

    expect(ctx.save).toHaveBeenCalled();
    expect(ctx.restore).toHaveBeenCalled();
    expect(ctx.quadraticCurveTo).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalledWith('WESTERN TRADITION  ·  3', expect.any(Number), expect.any(Number));
    expect(ctx.fillText).not.toHaveBeenCalledWith('EAST ASIAN TRADITION  ·  1', expect.any(Number), expect.any(Number));

    // Light mode render
    const lightCtx = createMockCanvasCtx();
    drawClusterTerritories(lightCtx, {
      nodes,
      clusterResult,
      globalScale: 0.25, // Hides subtitle below 0.35 threshold
      isLight: true,
    });
    expect(lightCtx.fillText).toHaveBeenCalledTimes(2);
  });
});
