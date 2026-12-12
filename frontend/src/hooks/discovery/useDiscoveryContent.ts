import { useCallback, useEffect, useRef, useState } from 'react';

import { fetchLooksFromApi, type LookApiItem } from '../../services/looksApi';
import { fetchPosterStories, type PosterStory } from '../../services/postersApi';
import { fetchPublicMoodboards, type Moodboard } from '../../services/moodboardApi';
import {
  fetchGalleriaCollections,
  fetchGalleriaEditorials,
  type GalleriaCollection,
  type GalleriaEditorial } from '../../services/galleriaApi';

/** Identity of each independently-loaded discovery module. */
export type DiscoveryModuleId =
  | 'looks'
  | 'posters'
  | 'moodboards'
  | 'collections'
  | 'editorials';

const MODULES: DiscoveryModuleId[] = ['looks', 'posters', 'moodboards', 'collections', 'editorials'];
type ModuleEpochs = Record<DiscoveryModuleId, number>;
const emptyEpochs = (): ModuleEpochs => ({ looks: 0, posters: 0, moodboards: 0, collections: 0, editorials: 0 });

/**
 * Discovery content is a set of independently useful modules. Each request
 * commits as soon as it settles, retaining the last good value on failure.
 * A keyed retry touches just its source; per-module epochs ensure a late
 * response can never replace a newer retry or a pull-to-refresh result.
 */
export function useDiscoveryContent() {
  const [looks, setLooks] = useState<LookApiItem[]>([]);
  const [posters, setPosters] = useState<PosterStory[]>([]);
  const [moodboards, setMoodboards] = useState<Moodboard[]>([]);
  const [collections, setCollections] = useState<GalleriaCollection[]>([]);
  const [editorials, setEditorials] = useState<GalleriaEditorial[]>([]);
  const [isDiscoveryLoading, setIsDiscoveryLoading] = useState(true);
  const [staleModules, setStaleModules] = useState<DiscoveryModuleId[]>([]);
  const [loadingModules, setLoadingModules] = useState<DiscoveryModuleId[]>([]);
  const epochs = useRef<ModuleEpochs>(emptyEpochs());
  const inFlight = useRef<Partial<Record<DiscoveryModuleId, Promise<void>>>>({});
  const mounted = useRef(false);
  const loadEpoch = useRef(0);

  const setModuleStale = useCallback((module: DiscoveryModuleId, stale: boolean) => {
    setStaleModules((current) => {
      if (stale) return current.includes(module) ? current : [...current, module];
      return current.filter((candidate) => candidate !== module);
    });
  }, []);

  const retryModule = useCallback((module: DiscoveryModuleId, force = false): Promise<void> => {
    const pending = inFlight.current[module];
    if (pending && !force) return pending;
    const request = ++epochs.current[module];
    setLoadingModules((current) => current.includes(module) ? current : [...current, module]);
    const task = (async () => {
      try {
        switch (module) {
          case 'looks': {
            const response = await fetchLooksFromApi({ status: 'published', sort: 'foryou', limit: 6 });
            if (!mounted.current || request !== epochs.current.looks) return;
            setLooks(response.items ?? []);
            break;
          }
          case 'posters': {
            const response = await fetchPosterStories({ active: true, limit: 4 });
            if (!mounted.current || request !== epochs.current.posters) return;
            setPosters(response.items ?? []);
            break;
          }
          case 'moodboards': {
            const response = await fetchPublicMoodboards();
            if (!mounted.current || request !== epochs.current.moodboards) return;
            setMoodboards(response.filter((moodboard) => !moodboard.isDemo));
            break;
          }
          case 'collections': {
            const response = await fetchGalleriaCollections();
            if (!mounted.current || request !== epochs.current.collections) return;
            setCollections(response);
            break;
          }
          case 'editorials': {
            const response = await fetchGalleriaEditorials();
            if (!mounted.current || request !== epochs.current.editorials) return;
            setEditorials(response);
            break;
          }
        }
        setModuleStale(module, false);
      } catch {
        if (mounted.current && request === epochs.current[module]) setModuleStale(module, true);
        // A module failure is local. Existing content stays on screen and the
        // feed positions its retry beside that module.
      } finally {
        if (mounted.current && request === epochs.current[module]) {
          setLoadingModules((current) => current.filter((candidate) => candidate !== module));
        }
      }
    })();
    inFlight.current[module] = task;
    void task.finally(() => {
      if (inFlight.current[module] === task) delete inFlight.current[module];
    });
    return task;
  }, [setModuleStale]);

  const loadDiscoveryContent = useCallback(async () => {
    const request = ++loadEpoch.current;
    if (mounted.current) setIsDiscoveryLoading(true);
    await Promise.all(MODULES.map((module) => retryModule(module, true)));
    if (mounted.current && request === loadEpoch.current) setIsDiscoveryLoading(false);
  }, [retryModule]);

  useEffect(() => {
    mounted.current = true;
    void loadDiscoveryContent();
    return () => {
      mounted.current = false;
      loadEpoch.current += 1;
      for (const module of MODULES) epochs.current[module] += 1;
    };
  }, [loadDiscoveryContent]);

  return {
    looks,
    posters,
    moodboards,
    collections,
    editorials,
    isDiscoveryLoading,
    discoveryFailed: staleModules.length === MODULES.length,
    staleModules,
    loadingModules,
    loadDiscoveryContent,
    retryModule,
  };
}
