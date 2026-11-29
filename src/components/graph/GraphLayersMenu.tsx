'use client';

import React, { useState, useRef, useMemo } from 'react';
import {
  Layers,
  Check,
  Globe,
  Compass,
  Brain,
  Users,
  Sparkles,
  Clock,
  Hourglass,
  ScatterChart,
  Focus,
} from 'lucide-react';
import {
  Branch,
  DomainId,
  BRANCH_METAS,
  DOMAINS,
  getBranchesForDomain,
  ClusteringConfig,
  ClusteringMode,
  KMeansDimension,
  ClusterDescriptor,
  DEFAULT_CLUSTERING_CONFIG,
} from '../../lib/types';
import { useClickOutside } from '../../lib/hooks/useClickOutside';

export interface GraphLayersMenuProps {
  showConcepts: boolean;
  onToggleConcepts: () => void;
  selectedBranch: Branch | 'all';
  onSelectBranch: (branch: Branch | 'all') => void;
  selectedDomain?: DomainId | 'all';
  onSelectDomain?: (domain: DomainId | 'all') => void;
  interdisciplinaryOnly?: boolean;
  onToggleInterdisciplinaryOnly?: () => void;
  branches?: Array<{ id: Branch | 'all'; label: string }>;
  spacingMultiplier: number;
  onSetSpacingMultiplier: (spacing: number) => void;
  isConceptSpotlighted?: boolean;
  focusedConceptTitle?: string;
  clusteringConfig?: ClusteringConfig;
  onChangeClusteringConfig?: (config: ClusteringConfig) => void;
  clusters?: ClusterDescriptor[];
  focusedClusterId?: string | null;
  onFocusCluster?: (clusterId: string) => void;
}

const CLUSTERING_MODES: Array<{
  id: ClusteringMode;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'chronological', label: 'Timeline', Icon: Clock },
  { id: 'domain', label: 'Domain', Icon: Compass },
  { id: 'region', label: 'Region', Icon: Globe },
  { id: 'time', label: 'Time', Icon: Hourglass },
  { id: 'kmeans', label: 'K-Means++', Icon: ScatterChart },
];

const KMEANS_DIMENSION_OPTIONS: Array<{ id: KMeansDimension; label: string }> = [
  { id: 'domain', label: 'Domain' },
  { id: 'region', label: 'Region' },
  { id: 'time', label: 'Time' },
  { id: 'network', label: 'Network' },
];

export function GraphLayersMenu({
  showConcepts,
  onToggleConcepts,
  selectedBranch,
  onSelectBranch,
  selectedDomain = 'all',
  onSelectDomain,
  interdisciplinaryOnly = false,
  onToggleInterdisciplinaryOnly,
  branches,
  spacingMultiplier,
  onSetSpacingMultiplier,
  isConceptSpotlighted = false,
  focusedConceptTitle,
  clusteringConfig = DEFAULT_CLUSTERING_CONFIG,
  onChangeClusteringConfig,
  clusters = [],
  focusedClusterId = null,
  onFocusCluster,
}: GraphLayersMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useClickOutside(menuRef, () => setIsOpen(false), isOpen);

  // Compute available branches based on active discipline filter
  const domainFilteredBranches = useMemo(() => {
    if (selectedDomain && selectedDomain !== 'all') {
      return getBranchesForDomain(selectedDomain);
    }
    return BRANCH_METAS;
  }, [selectedDomain]);

  const activeBranchLabel =
    selectedBranch !== 'all'
      ? BRANCH_METAS.find((b) => b.id === selectedBranch)?.label ||
        branches?.find((b) => b.id === selectedBranch)?.label ||
        selectedBranch
      : null;

  const activeDomainMeta =
    selectedDomain && selectedDomain !== 'all'
      ? DOMAINS.find((d) => d.id === selectedDomain)
      : null;

  const activeClusteringLabel =
    clusteringConfig.mode === 'chronological'
      ? null
      : clusteringConfig.mode === 'kmeans'
      ? `K-Means (k=${clusteringConfig.k})`
      : clusteringConfig.mode === 'time' && clusteringConfig.timeGrouping === 'kmeans'
      ? `Waves (k=${clusteringConfig.k})`
      : `Cluster: ${CLUSTERING_MODES.find((m) => m.id === clusteringConfig.mode)?.label || clusteringConfig.mode}`;

  const triggerLabel = activeBranchLabel
    ? activeBranchLabel
    : activeDomainMeta
    ? activeDomainMeta.name
    : interdisciplinaryOnly
    ? 'Bridges'
    : activeClusteringLabel
    ? activeClusteringLabel
    : 'Layers & Branches';

  const hasActiveFilter =
    selectedBranch !== 'all' ||
    showConcepts ||
    (selectedDomain && selectedDomain !== 'all') ||
    Boolean(interdisciplinaryOnly) ||
    clusteringConfig.mode !== 'chronological';

  const handleSetClusteringMode = (mode: ClusteringMode) => {
    onChangeClusteringConfig?.({ ...clusteringConfig, mode });
  };

  const handleSetK = (nextK: number) => {
    const clamped = Math.max(2, Math.min(12, nextK));
    onChangeClusteringConfig?.({ ...clusteringConfig, k: clamped });
  };

  const handleToggleDimension = (dim: KMeansDimension) => {
    if (!onChangeClusteringConfig) return;
    const exists = clusteringConfig.kmeansDimensions.includes(dim);
    if (exists && clusteringConfig.kmeansDimensions.length <= 1) return; // keep >= 1 dimension
    const nextDims = exists
      ? clusteringConfig.kmeansDimensions.filter((d) => d !== dim)
      : [...clusteringConfig.kmeansDimensions, dim];
    onChangeClusteringConfig({ ...clusteringConfig, kmeansDimensions: nextDims });
  };

  const domainGroups: Array<{ domain: DomainId; label: string }> = [
    { domain: 'philosophy', label: 'Philosophy' },
    { domain: 'psychology', label: 'Psychology' },
    { domain: 'sociology', label: 'Sociology' },
  ];

  return (
    <div className="relative font-serif" ref={menuRef}>
      {/* Trigger Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border backdrop-blur-md transition shadow-sm ${
          hasActiveFilter
            ? 'bg-[var(--gold-bg)] text-[var(--gold-accent)] border-[var(--gold-border)]'
            : 'bg-[var(--bg-card)]/90 text-[var(--text-muted)] border-[var(--border-main)] hover:text-[var(--text-main)] hover:border-[var(--gold-border)]'
        }`}
        title="Constellation Layers: Toggle concepts, filter disciplines & branches, and adjust density"
      >
        <Layers className="w-3.5 h-3.5 text-[var(--gold-accent)] shrink-0" />
        <span className="truncate max-w-[130px] sm:max-w-[160px]">{triggerLabel}</span>
        {showConcepts && (
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--gold-accent)] shrink-0" title="Concepts visible" />
        )}
        {!showConcepts && isConceptSpotlighted && (
          <span className="w-1.5 h-1.5 rounded-full bg-[#52b788] shrink-0" title={`Spotlight: ${focusedConceptTitle || 'Concept'}`} />
        )}
        <span className="text-[10px] text-[var(--text-dim)] ml-0.5 shrink-0">▾</span>
      </button>

      {/* Popover Menu */}
      {isOpen && (
        <div className="absolute top-full left-0 mt-2 z-50 w-72 sm:w-80 max-h-[calc(100vh-7rem)] overflow-y-auto bg-[var(--bg-card)] border border-[var(--border-strong)] rounded-2xl shadow-2xl p-3 text-[var(--text-main)] font-serif backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150">
          {/* Header */}
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--gold-accent)] px-2 pb-2 mb-2 border-b border-[var(--border-main)] flex items-center justify-between">
            <span>Layers & Viewing Controls</span>
          </div>

          {/* Section 1: Disciplinary Domain */}
          {onSelectDomain && (
            <div className="mb-3">
              <div className="text-[10px] font-semibold text-[var(--text-dim)] px-2 mb-1.5 uppercase font-mono tracking-wider">
                Disciplinary Domain
              </div>
              <div className="grid grid-cols-2 gap-1 px-1">
                <button
                  onClick={() => onSelectDomain('all')}
                  className={`px-2 py-1.5 rounded-xl text-xs flex items-center gap-1.5 transition ${
                    selectedDomain === 'all' && !interdisciplinaryOnly
                      ? 'bg-[var(--gold-bg)] text-[var(--gold-accent)] font-semibold border border-[var(--gold-border)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">All Disciplines</span>
                </button>
                <button
                  onClick={() => onSelectDomain('philosophy')}
                  className={`px-2 py-1.5 rounded-xl text-xs flex items-center gap-1.5 transition ${
                    selectedDomain === 'philosophy'
                      ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400 font-semibold border border-blue-500/30'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <Compass className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                  <span className="truncate">Philosophy</span>
                </button>
                <button
                  onClick={() => onSelectDomain('psychology')}
                  className={`px-2 py-1.5 rounded-xl text-xs flex items-center gap-1.5 transition ${
                    selectedDomain === 'psychology'
                      ? 'bg-teal-500/15 text-teal-600 dark:text-teal-400 font-semibold border border-teal-500/30'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <Brain className="w-3.5 h-3.5 text-teal-500 shrink-0" />
                  <span className="truncate">Psychology</span>
                </button>
                <button
                  onClick={() => onSelectDomain('sociology')}
                  className={`px-2 py-1.5 rounded-xl text-xs flex items-center gap-1.5 transition ${
                    selectedDomain === 'sociology'
                      ? 'bg-purple-500/15 text-purple-600 dark:text-purple-400 font-semibold border border-purple-500/30'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 text-purple-500 shrink-0" />
                  <span className="truncate">Sociology</span>
                </button>
              </div>

              {onToggleInterdisciplinaryOnly && (
                <div className="mt-1 px-1">
                  <button
                    onClick={onToggleInterdisciplinaryOnly}
                    className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs flex items-center justify-between transition ${
                      interdisciplinaryOnly
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold border border-amber-500/40'
                        : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'
                    }`}
                    title="Filter to thinkers whose work bridges across multiple disciplines"
                  >
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span>Interdisciplinary Bridges</span>
                    </div>
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] ${
                        interdisciplinaryOnly
                          ? 'bg-amber-500 text-white border-amber-500'
                          : 'border-[var(--border-strong)]'
                      }`}
                    >
                      {interdisciplinaryOnly && '✓'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Section 2: Network Elements */}
          <div className="mb-3 pt-2 border-t border-[var(--border-main)]">
            <div className="text-[10px] font-semibold text-[var(--text-dim)] px-2 mb-1 uppercase font-mono tracking-wider">
              Network Elements
            </div>
            <button
              onClick={onToggleConcepts}
              className={`w-full text-left px-2.5 py-2 rounded-xl text-xs flex items-center justify-between transition ${
                showConcepts
                  ? 'bg-[var(--gold-bg)] text-[var(--gold-accent)] border border-[var(--gold-border)] font-semibold'
                  : isConceptSpotlighted
                  ? 'bg-[#52b788]/10 text-[#52b788] border border-[#52b788]/25'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="text-sm">✦</span>
                <div>
                  <div className="font-semibold flex items-center gap-1.5">
                    <span>Landmark Concepts</span>
                    {!showConcepts && isConceptSpotlighted && (
                      <span className="text-[9px] font-mono px-1 py-0.2 bg-[#52b788]/20 text-[#52b788] rounded">
                        Spotlight
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-[var(--text-dim)]">
                    {showConcepts
                      ? 'Diamond nodes visible'
                      : isConceptSpotlighted
                      ? `Spotlight active: ${focusedConceptTitle ? `"${focusedConceptTitle}"` : '1 visible'} • Click to show all`
                      : 'Hidden (Thinkers only)'}
                  </div>
                </div>
              </div>
              <span
                className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] ${
                  showConcepts
                    ? 'bg-[var(--gold-accent)] text-[var(--bg-card)] border-[var(--gold-accent)]'
                    : isConceptSpotlighted
                    ? 'border-[#52b788]/40 text-[#52b788]'
                    : 'border-[var(--border-strong)]'
                }`}
              >
                {showConcepts ? '✓' : isConceptSpotlighted ? '◆' : null}
              </span>
            </button>
          </div>

          {/* Section 3: Branch Focus (Filtered by selected discipline) */}
          <div className="mb-3 pt-2 border-t border-[var(--border-main)]">
            <div className="text-[10px] font-semibold text-[var(--text-dim)] px-2 mb-1.5 uppercase font-mono tracking-wider flex items-center justify-between">
              <span>
                {activeDomainMeta
                  ? `${activeDomainMeta.name} Branches`
                  : 'Branch Focus'}
              </span>
              {selectedBranch !== 'all' && (
                <button
                  onClick={() => onSelectBranch('all')}
                  className="text-[10px] text-[var(--gold-accent)] hover:underline capitalize font-serif"
                >
                  Reset
                </button>
              )}
            </div>

            <div className="space-y-0.5 max-h-44 overflow-y-auto pr-1">
              {/* All Branches option */}
              <button
                onClick={() => onSelectBranch('all')}
                className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs flex items-center justify-between transition ${
                  selectedBranch === 'all'
                    ? 'bg-[var(--gold-bg)] text-[var(--gold-accent)] font-semibold border border-[var(--gold-border)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'
                }`}
              >
                <span className="truncate">
                  {activeDomainMeta
                    ? `All ${activeDomainMeta.name} Branches`
                    : 'All Branches'}
                </span>
                {selectedBranch === 'all' && (
                  <Check className="w-3.5 h-3.5 text-[var(--gold-accent)] shrink-0 ml-1" />
                )}
              </button>

              {/* Grouped view when All Disciplines is selected */}
              {(!selectedDomain || selectedDomain === 'all') ? (
                domainGroups.map((grp) => {
                  const grpBranches = domainFilteredBranches.filter((b) => b.domain === grp.domain);
                  if (grpBranches.length === 0) return null;
                  return (
                    <div key={grp.domain} className="pt-1.5">
                      <div className="text-[9px] font-mono uppercase tracking-wider text-[var(--text-dim)] px-2 pb-0.5">
                        {grp.label}
                      </div>
                      {grpBranches.map((b) => {
                        const isSelected = selectedBranch === b.id;
                        return (
                          <button
                            key={b.id}
                            onClick={() => onSelectBranch(b.id)}
                            className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs flex items-center justify-between transition ${
                              isSelected
                                ? 'bg-[var(--gold-bg)] text-[var(--gold-accent)] font-semibold border border-[var(--gold-border)]'
                                : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'
                            }`}
                          >
                            <span className="truncate">{b.label}</span>
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 text-[var(--gold-accent)] shrink-0 ml-1" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                })
              ) : (
                /* Filtered flat view when a specific discipline is selected */
                domainFilteredBranches.map((b) => {
                  const isSelected = selectedBranch === b.id;
                  return (
                    <button
                      key={b.id}
                      onClick={() => onSelectBranch(b.id)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs flex items-center justify-between transition ${
                        isSelected
                          ? 'bg-[var(--gold-bg)] text-[var(--gold-accent)] font-semibold border border-[var(--gold-border)]'
                          : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      <span className="truncate">{b.label}</span>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[var(--gold-accent)] shrink-0 ml-1" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Section 4: Constellation Clustering & K-Means++ */}
          {onChangeClusteringConfig && (
            <div className="mb-3 pt-2 border-t border-[var(--border-main)]">
              <div className="text-[10px] font-semibold text-[var(--text-dim)] px-2 mb-1.5 uppercase font-mono tracking-wider flex items-center justify-between">
                <span>Constellation Clustering</span>
                {clusteringConfig.mode !== 'chronological' && (
                  <button
                    onClick={() => handleSetClusteringMode('chronological')}
                    className="text-[10px] text-[var(--gold-accent)] hover:underline capitalize font-serif"
                  >
                    Reset
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1 px-1">
                {CLUSTERING_MODES.map(({ id, label, Icon }) => {
                  const isActive = clusteringConfig.mode === id;
                  return (
                    <button
                      key={id}
                      onClick={() => handleSetClusteringMode(id)}
                      className={`px-2 py-1.5 rounded-xl text-[11px] flex items-center justify-center gap-1 transition ${
                        isActive
                          ? 'bg-[var(--gold-bg)] text-[var(--gold-accent)] font-semibold border border-[var(--gold-border)]'
                          : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      <Icon className="w-3 h-3 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Domain mode option: isolate interdisciplinary bridges */}
              {clusteringConfig.mode === 'domain' && (
                <div className="mt-1.5 px-1">
                  <button
                    onClick={() =>
                      onChangeClusteringConfig({
                        ...clusteringConfig,
                        separateBridges: !clusteringConfig.separateBridges,
                      })
                    }
                    className={`w-full text-left px-2.5 py-1.5 rounded-xl text-[11px] flex items-center justify-between transition ${
                      clusteringConfig.separateBridges
                        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-semibold'
                        : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span>Separate Bridges Island</span>
                    <span className="font-mono text-[10px]">
                      {clusteringConfig.separateBridges ? 'On' : 'Off'}
                    </span>
                  </button>
                </div>
              )}

              {/* Time mode sub-selector: Canonical Eras vs K-Means Waves */}
              {clusteringConfig.mode === 'time' && (
                <div className="mt-1.5 px-1 grid grid-cols-2 gap-1">
                  {[
                    { id: 'eras' as const, label: 'Canonical Eras' },
                    { id: 'kmeans' as const, label: 'K-Means Waves' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      onClick={() =>
                        onChangeClusteringConfig({ ...clusteringConfig, timeGrouping: opt.id })
                      }
                      className={`py-1 px-2 rounded-lg text-[11px] transition text-center ${
                        clusteringConfig.timeGrouping === opt.id
                          ? 'bg-[var(--gold-bg)] text-[var(--gold-accent)] font-semibold border border-[var(--gold-border)]'
                          : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              {/* K-Means++ controls: k stepper & feature dimensions */}
              {(clusteringConfig.mode === 'kmeans' ||
                (clusteringConfig.mode === 'time' && clusteringConfig.timeGrouping === 'kmeans')) && (
                <div className="mt-2 px-2 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-main)] space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-muted)]">Clusters (k)</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleSetK(clusteringConfig.k - 1)}
                        disabled={clusteringConfig.k <= 2}
                        aria-label="Decrease cluster count"
                        className="w-5 h-5 rounded-md border border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-main)] disabled:opacity-40 flex items-center justify-center text-xs hover:border-[var(--gold-border)]"
                      >
                        -
                      </button>
                      <span className="font-mono font-semibold text-[var(--gold-accent)] w-5 text-center">
                        {clusteringConfig.k}
                      </span>
                      <button
                        onClick={() => handleSetK(clusteringConfig.k + 1)}
                        disabled={clusteringConfig.k >= 12}
                        aria-label="Increase cluster count"
                        className="w-5 h-5 rounded-md border border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-main)] disabled:opacity-40 flex items-center justify-center text-xs hover:border-[var(--gold-border)]"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {clusteringConfig.mode === 'kmeans' && (
                    <div>
                      <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)] mb-1">
                        Feature Dimensions
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        {KMEANS_DIMENSION_OPTIONS.map((dim) => {
                          const isSelected = clusteringConfig.kmeansDimensions.includes(dim.id);
                          return (
                            <button
                              key={dim.id}
                              onClick={() => handleToggleDimension(dim.id)}
                              className={`px-2 py-1 rounded-lg text-[11px] flex items-center justify-between transition ${
                                isSelected
                                  ? 'bg-[var(--gold-bg)] text-[var(--gold-accent)] border border-[var(--gold-border)] font-semibold'
                                  : 'bg-[var(--bg-card)] text-[var(--text-muted)] border border-[var(--border-main)] hover:text-[var(--text-main)]'
                              }`}
                            >
                              <span>{dim.label}</span>
                              {isSelected && <Check className="w-3 h-3 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Active Cluster Territory Jump Chips */}
              {clusteringConfig.mode !== 'chronological' && clusters.length > 0 && (
                <div className="mt-2 px-1">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)] px-1 mb-1 flex items-center gap-1">
                    <Focus className="w-3 h-3 text-[var(--gold-accent)]" />
                    <span>Territories ({clusters.length})</span>
                  </div>
                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                    {clusters.map((c) => {
                      const isFocused = focusedClusterId === c.id;
                      return (
                        <button
                          key={c.id}
                          onClick={() => onFocusCluster?.(c.id)}
                          className={`px-2 py-0.5 rounded-lg text-[10px] flex items-center gap-1.5 border transition ${
                            isFocused
                              ? 'bg-[var(--gold-bg)] text-[var(--gold-accent)] border-[var(--gold-border)] font-semibold'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-main)] hover:text-[var(--text-main)] hover:border-[var(--gold-border)]'
                          }`}
                          title={c.subtitle ? `${c.label} (${c.subtitle})` : c.label}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: c.color }}
                          />
                          <span className="truncate max-w-[125px]">{c.label}</span>
                          <span className="font-mono opacity-70">{c.count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Section 5: Graph Density & Spacing */}
          <div className="pt-2 border-t border-[var(--border-main)]">
            <div className="text-[10px] font-semibold text-[var(--text-dim)] px-2 mb-1.5 uppercase font-mono tracking-wider flex items-center justify-between">
              <span>Constellation Spread</span>
              <span className="font-mono text-[10px] text-[var(--gold-accent)]">
                {spacingMultiplier.toFixed(1)}x
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 px-1">
              {[
                { val: 1.4, label: 'Compact' },
                { val: 1.9, label: 'Balanced' },
                { val: 2.4, label: 'Spacious' },
              ].map((s) => (
                <button
                  key={s.val}
                  onClick={() => onSetSpacingMultiplier(s.val)}
                  className={`py-1 px-2 rounded-lg text-[11px] font-serif transition text-center ${
                    Math.abs(spacingMultiplier - s.val) < 0.1
                      ? 'bg-[var(--gold-bg)] text-[var(--gold-accent)] font-semibold border border-[var(--gold-border)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
