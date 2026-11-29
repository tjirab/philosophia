'use client';

import React, { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Compass,
  GitFork,
  Search,
  HelpCircle,
  GitPullRequest,
} from 'lucide-react';
import {
  eras,
  traditions,
  domains,
  philosophers,
  concepts,
  edges,
  media,
  getVisualGraph,
} from '../lib/graph/graph-service';
import {
  Branch,
  EraId,
  DomainId,
  ExplorationState,
  ScoringMethodology,
  ClusteringConfig,
  DEFAULT_CLUSTERING_CONFIG,
  getDomainForBranch,
} from '../lib/types';
import { ForceGraphView } from '../components/graph/ForceGraphView';
import { DossierDrawer } from '../components/drawer/DossierDrawer';
import { EdgeDossierDrawer } from '../components/drawer/EdgeDossierDrawer';
import { LineagePathModal } from '../components/pathfinding/LineagePathModal';
import { SearchPalette } from '../components/search/SearchPalette';
import { GraphLegendModal } from '../components/legend/GraphLegendModal';
import { AppearanceSettingsMenu } from '../components/settings/AppearanceSettingsModal';
import { SuggestionModal } from '../components/submission/SuggestionModal';
import { GlobalAudioPlayer } from '../components/audio/GlobalAudioPlayer';

function HomePageContent() {
  const searchParams = useSearchParams();
  const initialEdge = searchParams.get('focusEdge') || searchParams.get('edge');
  const initialNode = searchParams.get('node');
  const initialEdgeObj = initialEdge
    ? edges.find((e) => e.id === initialEdge || `${e.source}--${e.target}` === initialEdge)
    : undefined;
  const isInitialConcept = Boolean(
    (initialNode && concepts.some((c) => c.id === initialNode)) ||
    (initialEdgeObj && concepts.some((c) => c.id === initialEdgeObj.source || c.id === initialEdgeObj.target))
  );

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(initialNode || null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(initialEdge || null);
  const [selectedEraId, setSelectedEraId] = useState<string>('all');
  const [isolateEra, setIsolateEra] = useState<boolean>(true);
  const [selectedDomain, setSelectedDomain] = useState<DomainId | 'all'>('all');
  const [interdisciplinaryOnly, setInterdisciplinaryOnly] = useState<boolean>(false);
  const [selectedBranch, setSelectedBranch] = useState<Branch | 'all'>('all');
  const [showConcepts, setShowConcepts] = useState<boolean>(isInitialConcept);
  const [isExplorationMode, setIsExplorationMode] = useState<boolean>(false);
  const [explorationFilter, setExplorationFilter] = useState<ExplorationState | 'all'>('all');
  const [methodology, setMethodology] = useState<ScoringMethodology>('canonical');
  const [clusteringConfig, setClusteringConfig] = useState<ClusteringConfig>(DEFAULT_CLUSTERING_CONFIG);
  const [highlightedPathNodes, setHighlightedPathNodes] = useState<string[]>([]);

  // Modals state
  const [isPathModalOpen, setIsPathModalOpen] = useState<boolean>(false);
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [isLegendOpen, setIsLegendOpen] = useState<boolean>(false);
  const [isSuggestionOpen, setIsSuggestionOpen] = useState<boolean>(false);
  const [suggestionTargetId, setSuggestionTargetId] = useState<string | null>(null);
  const [pathStartId, setPathStartId] = useState<string>('plato');
  const [pathTargetId, setPathTargetId] = useState<string>('arthur-schopenhauer');

  // Deep-linking URL parameter handler (e.g. ?focusEdge=socrates--plato or ?node=plato)
  useEffect(() => {
    const syncFromUrl = () => {
      const edgeParam = searchParams.get('focusEdge') || searchParams.get('edge');
      const nodeParam = searchParams.get('node');
      if (edgeParam) {
        setSelectedEdgeId(edgeParam);
        setSelectedNodeId(null);
        const edge = edges.find((e) => e.id === edgeParam || `${e.source}--${e.target}` === edgeParam);
        if (edge && concepts.some((c) => c.id === edge.source || c.id === edge.target)) {
          setShowConcepts(true);
        }
      } else if (nodeParam) {
        setSelectedNodeId(nodeParam);
        setSelectedEdgeId(null);
        if (concepts.some((c) => c.id === nodeParam)) {
          setShowConcepts(true);
        }
        const phil = philosophers.find((p) => p.id === nodeParam);
        if (phil && selectedEraId !== 'all' && phil.eraId !== selectedEraId) {
          setSelectedEraId('all');
        }
        const conc = concepts.find((c) => c.id === nodeParam);
        if (conc && selectedEraId !== 'all' && conc.eraId !== selectedEraId) {
          setSelectedEraId('all');
        }
        if (phil && selectedDomain !== 'all') {
          const pDomains = phil.domains || ['philosophy'];
          if (!pDomains.includes(selectedDomain)) {
            setSelectedDomain('all');
          }
        }
        if (conc && selectedDomain !== 'all') {
          const cDomains = conc.domainId ? [conc.domainId] : ['philosophy'];
          if (!cDomains.includes(selectedDomain)) {
            setSelectedDomain('all');
          }
        }
        if (conc && selectedBranch !== 'all' && conc.branch !== selectedBranch) {
          setSelectedBranch('all');
        }
      }
    };

    syncFromUrl();
  }, [searchParams, selectedEraId, selectedDomain, selectedBranch]);

  useEffect(() => {
    const handlePopState = () => {
      if (typeof window !== 'undefined') {
        const sp = new URLSearchParams(window.location.search);
        const edge = sp.get('focusEdge') || sp.get('edge');
        const node = sp.get('node');
        if (edge) {
          setSelectedEdgeId(edge);
          setSelectedNodeId(null);
          const e = edges.find((item) => item.id === edge || `${item.source}--${item.target}` === edge);
          if (e && concepts.some((c) => c.id === e.source || c.id === e.target)) {
            setShowConcepts(true);
          }
        } else if (node) {
          setSelectedNodeId(node);
          setSelectedEdgeId(null);
          if (concepts.some((c) => c.id === node)) {
            setShowConcepts(true);
          }
          const phil = philosophers.find((p) => p.id === node);
          if (phil && selectedEraId !== 'all' && phil.eraId !== selectedEraId) {
            setSelectedEraId('all');
          }
          const conc = concepts.find((c) => c.id === node);
          if (conc && selectedEraId !== 'all' && conc.eraId !== selectedEraId) {
            setSelectedEraId('all');
          }
          if (phil && selectedDomain !== 'all') {
            const pDomains = phil.domains || ['philosophy'];
            if (!pDomains.includes(selectedDomain)) {
              setSelectedDomain('all');
            }
          }
          if (conc && selectedDomain !== 'all') {
            const cDomains = conc.domainId ? [conc.domainId] : ['philosophy'];
            if (!cDomains.includes(selectedDomain)) {
              setSelectedDomain('all');
            }
          }
          if (conc && selectedBranch !== 'all' && conc.branch !== selectedBranch) {
            setSelectedBranch('all');
          }
        }
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [selectedEraId, selectedDomain, selectedBranch]);

  // Keyboard shortcut listener for Search (Cmd+K / Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setIsSearchOpen(false);
        setIsPathModalOpen(false);
        setIsLegendOpen(false);
        setIsSuggestionOpen(false);
        setSelectedEdgeId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Compute visual graph based on current filters
  const { nodes, links } = useMemo(() => {
    let eraIdFilter: EraId | 'all' = 'all';
    let maxYearFilter: number | undefined = undefined;

    if (selectedEraId !== 'all') {
      const eraObj = eras.find((e) => e.id === selectedEraId);
      if (isolateEra) {
        eraIdFilter = selectedEraId as EraId;
      } else if (eraObj) {
        maxYearFilter = eraObj.endYear;
      }
    }

    return getVisualGraph({
      maxYear: maxYearFilter,
      eraId: eraIdFilter,
      domainId: selectedDomain,
      interdisciplinaryOnly,
      branch: selectedBranch,
      includeConcepts: showConcepts,
      focusedNodeId: selectedNodeId,
      explorationFilter: isExplorationMode ? explorationFilter : 'all',
      methodology,
    });
  }, [selectedEraId, isolateEra, selectedDomain, interdisciplinaryOnly, selectedBranch, showConcepts, selectedNodeId, isExplorationMode, explorationFilter, methodology]);

  const handleSelectDomain = useCallback((domain: DomainId | 'all') => {
    setSelectedDomain(domain);
    if (domain !== 'all' && selectedBranch !== 'all') {
      const branchDomain = getDomainForBranch(selectedBranch);
      if (branchDomain && branchDomain !== domain) {
        setSelectedBranch('all');
      }
    }
  }, [selectedBranch]);

  const handleSelectBranch = useCallback((branch: Branch | 'all') => {
    setSelectedBranch(branch);
    if (branch !== 'all') {
      setShowConcepts(true);
    }
  }, []);

  const handleSelectNode = useCallback(
    (nodeId: string | null) => {
      setSelectedNodeId(nodeId);
      if (nodeId) {
        setSelectedEdgeId(null);
        // If the selected node is a concept, ensure concepts are shown on canvas
        if (concepts.some((c) => c.id === nodeId)) {
          setShowConcepts(true);
        }
        // If the thinker belongs to an era outside the active era filter, reset era filter to 'all' so their contemporaries and links are visible
        const phil = philosophers.find((p) => p.id === nodeId);
        if (phil && selectedEraId !== 'all' && phil.eraId !== selectedEraId) {
          setSelectedEraId('all');
        }
        const conc = concepts.find((c) => c.id === nodeId);
        if (conc && selectedEraId !== 'all' && conc.eraId !== selectedEraId) {
          setSelectedEraId('all');
        }
        // If domain filter is active and excludes this thinker, reset domain filter to 'all'
        if (phil && selectedDomain !== 'all') {
          const pDomains = phil.domains || ['philosophy'];
          if (!pDomains.includes(selectedDomain)) {
            setSelectedDomain('all');
          }
        }
        if (conc && selectedDomain !== 'all') {
          const cDomains = conc.domainId ? [conc.domainId] : ['philosophy'];
          if (!cDomains.includes(selectedDomain)) {
            setSelectedDomain('all');
          }
        }
        if (conc && selectedBranch !== 'all' && conc.branch !== selectedBranch) {
          setSelectedBranch('all');
        }
      }
    },
    [selectedEraId, selectedDomain, selectedBranch]
  );

  const handleSelectEdge = useCallback((edgeId: string | null) => {
    setSelectedEdgeId(edgeId);
    if (edgeId) {
      setSelectedNodeId(null);
    }
  }, []);

  const handleOpenPathModal = useCallback((startId?: string, targetId?: string) => {
    if (startId) setPathStartId(startId);
    if (targetId) setPathTargetId(targetId);
    setIsPathModalOpen(true);
  }, []);

  const handleOpenSuggestion = useCallback((targetId?: string | null) => {
    setSuggestionTargetId(targetId || selectedNodeId || null);
    setIsSuggestionOpen(true);
  }, [selectedNodeId]);

  const handleHighlightPath = useCallback((pathNodes: string[]) => {
    setHighlightedPathNodes(pathNodes);
    if (pathNodes.length > 0) {
      setSelectedNodeId(pathNodes[0]);
    }
  }, []);

  const handleClearPath = useCallback(() => {
    setHighlightedPathNodes([]);
  }, []);

  return (
    <div className="relative w-screen h-screen overflow-hidden flex flex-col bg-[var(--bg-main)] text-[var(--text-main)] font-serif">
      {/* Top Classical Navigation Bar */}
      <header className="absolute top-0 inset-x-0 z-30 h-16 bg-[var(--bg-card)]/90 backdrop-blur-md border-b border-[var(--border-main)] px-3 sm:px-6 flex items-center justify-between shadow-sm">
        {/* Logo & Classical Title */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-main)] flex items-center justify-center text-[var(--gold-accent)] shadow-sm shrink-0">
            <Compass className="w-4 h-4 text-[var(--gold-accent)]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-serif font-bold text-base tracking-wider text-[var(--text-main)] shrink-0">
                PHILOSOPHIA
              </span>
              <span className="hidden md:inline-block text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[var(--gold-accent)] border border-[var(--border-main)] whitespace-nowrap">
                Lineage of Ideas
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-dim)] hidden sm:block truncate">
              Mapping intellectual influence from Antiquity to Modernity
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Appearance & Font Settings */}
          <AppearanceSettingsMenu />

          {/* Folio Key / Legend */}
          <button
            onClick={() => setIsLegendOpen(true)}
            className="flex items-center gap-1.5 p-2 sm:px-3 sm:py-1.5 bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-main)] border border-[var(--border-main)] hover:border-[var(--border-strong)] rounded-xl text-xs transition font-serif"
            title="Folio Key (Colors, Nodes & Relations)"
          >
            <HelpCircle className="w-3.5 h-3.5 text-[var(--gold-accent)]" />
            <span className="hidden md:inline">Folio Key</span>
          </button>

          {/* Contribute / Suggest Content */}
          <button
            onClick={() => handleOpenSuggestion(selectedNodeId)}
            className="hidden lg:flex items-center gap-1.5 px-3 py-1.5 bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-main)] border border-[var(--border-main)] hover:border-[var(--border-strong)] rounded-xl text-xs transition font-serif"
            title="Suggest an edit, book citation, or podcast link via GitHub"
          >
            <GitPullRequest className="w-3.5 h-3.5 text-[var(--gold-accent)]" />
            <span>Contribute</span>
          </button>

          {/* Search Trigger */}
          <button
            onClick={() => setIsSearchOpen(true)}
            className="flex items-center gap-1.5 sm:gap-2 p-2 sm:px-3 sm:py-1.5 bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-main)] border border-[var(--border-main)] rounded-xl text-xs transition"
            title="Search Folio (⌘K)"
          >
            <Search className="w-3.5 h-3.5 text-[var(--gold-accent)]" />
            <span className="hidden sm:inline">Search</span>
            <kbd className="hidden md:inline-block text-[10px] font-mono bg-[var(--bg-card)] px-1.5 py-0.5 rounded text-[var(--text-dim)] border border-[var(--border-main)]">
              ⌘K
            </kbd>
          </button>

          {/* Trace Lineage Path Button */}
          <button
            onClick={() => handleOpenPathModal(selectedNodeId || 'plato')}
            className="flex items-center gap-1.5 p-2 sm:px-3.5 sm:py-1.5 bg-[var(--gold-bg)] hover:bg-[var(--bg-hover)] text-[var(--gold-accent)] border border-[var(--gold-border)] rounded-xl text-xs font-semibold tracking-wide transition shadow-sm"
            title="Trace Lineage Path"
          >
            <GitFork className="w-3.5 h-3.5 text-[var(--gold-accent)] shrink-0" />
            <span className="hidden sm:inline">Trace Lineage</span>
          </button>
        </div>
      </header>

      {/* Main Graph Viewport */}
      <main className="flex-1 w-full h-full relative pt-16">
        <ForceGraphView
          nodes={nodes}
          links={links}
          selectedNodeId={selectedNodeId}
          onSelectNode={handleSelectNode}
          selectedEdgeId={selectedEdgeId}
          onSelectEdge={handleSelectEdge}
          highlightedPathNodes={highlightedPathNodes}
          onClearPath={handleClearPath}
          selectedDomain={selectedDomain}
          onSelectDomain={handleSelectDomain}
          interdisciplinaryOnly={interdisciplinaryOnly}
          onToggleInterdisciplinaryOnly={() => setInterdisciplinaryOnly(!interdisciplinaryOnly)}
          selectedBranch={selectedBranch}
          onSelectBranch={handleSelectBranch}
          showConcepts={showConcepts}
          onToggleConcepts={() => setShowConcepts(!showConcepts)}
          onOpenLegend={() => setIsLegendOpen(true)}
          eras={eras}
          selectedEraId={selectedEraId}
          onSelectEra={setSelectedEraId}
          isolateEra={isolateEra}
          onToggleIsolateEra={setIsolateEra}
          isExplorationMode={isExplorationMode}
          onToggleExplorationMode={setIsExplorationMode}
          explorationFilter={explorationFilter}
          onSelectExplorationFilter={setExplorationFilter}
          methodology={methodology}
          onSelectMethodology={setMethodology}
          clusteringConfig={clusteringConfig}
          onChangeClusteringConfig={setClusteringConfig}
        />
      </main>

      {/* Slide-out Node Dossier Drawer */}
      <DossierDrawer
        selectedNodeId={selectedNodeId}
        onClose={() => setSelectedNodeId(null)}
        onSelectNode={handleSelectNode}
        onSelectEdge={handleSelectEdge}
        onTracePath={handleOpenPathModal}
        onOpenSuggestion={handleOpenSuggestion}
        methodology={methodology}
        showConcepts={showConcepts}
        onToggleConcepts={() => setShowConcepts(!showConcepts)}
      />

      {/* Slide-out Edge Academic Proof Dossier Drawer */}
      <EdgeDossierDrawer
        selectedEdgeId={selectedEdgeId}
        onClose={() => setSelectedEdgeId(null)}
        onSelectNode={handleSelectNode}
        onTracePath={handleOpenPathModal}
      />

      {/* Lineage Pathfinding Modal */}
      <LineagePathModal
        isOpen={isPathModalOpen}
        onClose={() => setIsPathModalOpen(false)}
        philosophers={philosophers}
        concepts={concepts}
        edges={edges}
        initialStartId={pathStartId}
        initialTargetId={pathTargetId}
        onHighlightPath={handleHighlightPath}
      />

      {/* Search Palette */}
      <SearchPalette
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        philosophers={philosophers}
        concepts={concepts}
        onSelectNode={handleSelectNode}
        showConcepts={showConcepts}
      />

      {/* Folio Key / Legend Modal */}
      <GraphLegendModal
        isOpen={isLegendOpen}
        onClose={() => setIsLegendOpen(false)}
      />

      {/* Suggestion / Contribution Modal */}
      <SuggestionModal
        isOpen={isSuggestionOpen}
        onClose={() => setIsSuggestionOpen(false)}
        philosophers={philosophers}
        concepts={concepts}
        initialTargetNodeId={suggestionTargetId}
      />

      {/* Persistent Global Folio Audio Player */}
      <GlobalAudioPlayer onSelectNode={handleSelectNode} />

      {/* Accessible Screen Reader Live Announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {selectedNodeId ? `Selected ${selectedNodeId} dossier open` : 'Constellation view active'}
        {selectedEraId !== 'all' ? `, filtered to era ${selectedEraId}` : ''}
        {selectedDomain !== 'all' ? `, domain ${selectedDomain}` : ''}
        {clusteringConfig.mode !== 'chronological' ? `, clustered by ${clusteringConfig.mode}` : ''}
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={null}>
      <HomePageContent />
    </Suspense>
  );
}
