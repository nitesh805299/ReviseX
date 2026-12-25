import { create } from 'zustand';
import { api } from '../lib/api';
import { resolveSnapshotFromResponse } from '../lib/chunkLoader';

let autosaveTimer = null;
let latestNavRequestId = 0;

function makeClientId() {
  return `chg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeUrlKey(url) {
  if (!url) return '';
  try {
    const u = new URL(url);
    u.hash = '';
    const cleanPath = (u.pathname || '/').replace(/\/+$/, '') || '/';
    return `${u.origin}${cleanPath}${u.search}`;
  } catch {
    return String(url).trim();
  }
}

export const useEditorStore = create((set, get) => ({
  project: null,
  pages: [],
  activePageId: null,
  activePageUrl: '',
  snapshotHtml: '',
  layers: [],
  navLinks: [],
  navHistory: [],
  session: null,
  sessionLoading: false,
  captureLoading: false,
  loadProgress: null,
  sessionError: null,
  navError: null,
  lastFailedUrl: null,

  mode: 'edit', // 'edit' | 'preview'
  compareView: 'edited', // 'edited' | 'original'
  viewMode: 'dom', // 'dom' | 'stream'
  viewport: 'desktop', // 'desktop' | 'tablet' | 'mobile'
  rightTab: 'inspector', // 'inspector' | 'history'

  selectedElement: null,
  patches: [],
  undoStack: [], // array of { label, timestamp, patches }
  redoStack: [],
  revisions: [],
  assets: [],
  streamFrame: null,

  saveStatus: 'saved', // 'saved' | 'saving' | 'unsaved' | 'error'
  lastSavedAt: null,

  resetEditor: () => {
    if (autosaveTimer) clearTimeout(autosaveTimer);
    set({
      project: null,
      pages: [],
      activePageId: null,
      activePageUrl: '',
      snapshotHtml: '',
      layers: [],
      navLinks: [],
      navHistory: [],
      session: null,
      sessionLoading: false,
      captureLoading: false,
      loadProgress: null,
      sessionError: null,
      navError: null,
      lastFailedUrl: null,
      selectedElement: null,
      compareView: 'edited',
      patches: [],
      undoStack: [],
      redoStack: [],
      revisions: [],
      assets: [],
      streamFrame: null,
      saveStatus: 'saved',
    });
  },

  loadProjectAndStartSession: async (projectId) => {
    set({ sessionLoading: true, loadProgress: null, sessionError: null, navError: null, lastFailedUrl: null });
    try {
      const [{ data: projData }, { data: assetData }] = await Promise.all([
        api.get(`/projects/${projectId}`),
        api.get(`/projects/${projectId}/assets`),
      ]);

      const project = projData.project;
      const pages = projData.pages || [];
      const changes = (projData.changes || []).map((c) => ({
        ...c,
        clientId: c.clientId || c._id || makeClientId(),
      }));
      const revisions = projData.revisions || [];

      const firstPage = pages[0] || null;
      set({
        project,
        pages,
        patches: changes,
        revisions,
        assets: assetData.assets || [],
        activePageId: firstPage?._id || null,
        activePageUrl: firstPage?.originalUrl || project.originalUrl,
        snapshotHtml: '',
        layers: [],
        navLinks: firstPage?.navLinks || [],
        navHistory: [],
        undoStack: [],
        redoStack: [],
        saveStatus: 'saved',
      });

      // Start isolated Playwright browser session
      const { data: sessData } = await api.post('/browser/sessions', {
        projectId,
        url: project.originalUrl,
        viewport: get().viewport,
      });

      const snapshotHtml = await resolveSnapshotFromResponse({
        data: sessData,
        projectId,
        onProgress: (progress) => set({ loadProgress: progress }),
      });

      set({
        session: sessData.session,
        activePageId: sessData.page?._id || firstPage?._id,
        activePageUrl: sessData.page?.originalUrl || project.originalUrl,
        snapshotHtml,
        layers: sessData.layers || [],
        navLinks: sessData.navLinks || [],
        streamFrame: sessData.thumbnail || null,
        sessionLoading: false,
        loadProgress: null,
        navError: null,
      });

      // Refresh lightweight pages list
      const { data: refreshed } = await api.get(`/projects/${projectId}`);
      set({
        pages: refreshed.pages || [],
        project: refreshed.project,
      });
    } catch (err) {
      const message =
        err.response?.data?.error || err.message || 'Unable to load website inside isolated browser.';
      set({ sessionLoading: false, loadProgress: null, sessionError: message });
    }
  },

  clearNavError: () => set({ navError: null, lastFailedUrl: null }),

  navigateToUrl: async (targetUrl, options = {}) => {
    const { pushHistory = true, fallbackPageId = null } = options;
    const { session, project, activePageUrl, snapshotHtml, navHistory, pages } = get();
    if (!targetUrl) return;
    if (!session) {
      if (project) {
        await get().loadProjectAndStartSession(project._id);
      }
      return;
    }

    const reqId = ++latestNavRequestId;
    const prevUrl = activePageUrl;
    const hasExistingPage = Boolean(snapshotHtml);
    set({
      sessionLoading: true,
      sessionError: hasExistingPage ? null : null,
      navError: null,
      lastFailedUrl: null,
      selectedElement: null,
    });

    try {
      const { data } = await api.post(`/browser/sessions/${session._id}/navigate`, {
        url: targetUrl,
      });
      if (reqId !== latestNavRequestId) return;
      const nextUrl = data.page?.originalUrl || targetUrl;
      const shouldPush =
        pushHistory && prevUrl && normalizeUrlKey(prevUrl) !== normalizeUrlKey(nextUrl);

      const nextSnapshotHtml = await resolveSnapshotFromResponse({
        data,
        projectId: project?._id || session.projectId,
        onProgress: (progress) => {
          if (reqId === latestNavRequestId) set({ loadProgress: progress });
        },
      });
      if (reqId !== latestNavRequestId) return;

      set({
        session: data.session,
        activePageId: data.page?._id,
        activePageUrl: nextUrl,
        snapshotHtml: nextSnapshotHtml,
        layers: data.layers || [],
        navLinks: data.navLinks || [],
        navHistory: shouldPush ? [...navHistory.slice(-19), prevUrl] : navHistory,
        streamFrame: data.thumbnail || null,
        selectedElement: null,
        sessionLoading: false,
        loadProgress: null,
        navError: null,
        lastFailedUrl: null,
        viewMode: 'dom',
      });
      if (project) {
        const { data: refreshed } = await api.get(`/projects/${project._id}`);
        if (reqId === latestNavRequestId) set({ pages: refreshed.pages || [] });
      }
    } catch (err) {
      if (reqId !== latestNavRequestId) return;
      const message =
        err.response?.data?.error || err.message || 'Navigation failed in isolated browser.';

      // If this is a previously captured page and live navigation failed, fall back to cached snapshot
      const cachedMeta =
        (fallbackPageId && pages.find((p) => p._id === fallbackPageId)) ||
        pages.find((p) => normalizeUrlKey(p.originalUrl) === normalizeUrlKey(targetUrl));

      if (cachedMeta && project) {
        try {
          const { data: cached } = await api.get(`/projects/${project._id}/pages/${cachedMeta._id}`);
          const cachedHtml = await resolveSnapshotFromResponse({
            data: { ...cached, snapshotHtml: cached.page?.snapshotHtml },
            projectId: project._id,
            onProgress: (progress) => set({ loadProgress: progress }),
          });
          if (cachedHtml) {
            const shouldPush =
              pushHistory && prevUrl && normalizeUrlKey(prevUrl) !== normalizeUrlKey(cached.page.originalUrl);
            set({
              activePageId: cached.page._id,
              activePageUrl: cached.page.originalUrl,
              snapshotHtml: cachedHtml,
              layers: cached.page.layers || [],
              navLinks: cached.page.navLinks || [],
              navHistory: shouldPush ? [...navHistory.slice(-19), prevUrl] : navHistory,
              sessionLoading: false,
              loadProgress: null,
              navError: `Live refresh failed (${message}). Showing saved snapshot of this page.`,
              lastFailedUrl: targetUrl,
              viewMode: 'dom',
            });
            return;
          }
        } catch {
          // ignore fallback read error and surface original navigation error
        }
      }

      if (hasExistingPage) {
        set({
          sessionLoading: false,
          loadProgress: null,
          navError: message,
          lastFailedUrl: targetUrl,
        });
      } else {
        set({
          sessionLoading: false,
          loadProgress: null,
          sessionError: message,
          lastFailedUrl: targetUrl,
        });
      }
    }
  },

  goBackPage: async () => {
    const { navHistory } = get();
    if (navHistory.length === 0) return;
    const prevUrl = navHistory[navHistory.length - 1];
    set({ navHistory: navHistory.slice(0, -1) });
    await get().navigateToUrl(prevUrl, { pushHistory: false });
  },

  reloadCurrentPage: async () => {
    const { activePageUrl } = get();
    if (!activePageUrl) return;
    await get().navigateToUrl(activePageUrl, { pushHistory: false });
  },

  captureCurrentPage: async () => {
    const { session, project } = get();
    if (!session) return;
    set({ captureLoading: true, sessionError: null, selectedElement: null });
    try {
      const { data } = await api.post(`/browser/sessions/${session._id}/capture`);
      const capturedHtml = await resolveSnapshotFromResponse({
        data,
        projectId: project?._id || session.projectId,
        onProgress: (progress) => set({ loadProgress: progress }),
      });
      set({
        session: data.session,
        activePageId: data.page?._id,
        activePageUrl: data.page?.originalUrl || data.session?.currentUrl || get().activePageUrl,
        snapshotHtml: capturedHtml,
        layers: data.layers || [],
        navLinks: data.navLinks || [],
        streamFrame: data.thumbnail || null,
        captureLoading: false,
        loadProgress: null,
        viewMode: 'dom',
        compareView: 'edited',
        mode: 'edit',
      });
      if (project) {
        const { data: refreshed } = await api.get(`/projects/${project._id}`);
        set({ pages: refreshed.pages || [] });
      }
    } catch (err) {
      set({
        captureLoading: false,
        loadProgress: null,
        sessionError:
          err.response?.data?.error || 'Could not capture the current page for editing.',
      });
    }
  },

  setViewport: async (viewport) => {
    set({ viewport });
    const { session } = get();
    if (session) {
      try {
        const { data } = await api.post(`/browser/sessions/${session._id}/viewport`, { viewport });
        if (data.frame) set({ streamFrame: data.frame });
      } catch {
        // Non-fatal if session already expired
      }
    }
  },

  setMode: (mode) =>
    set((state) => ({
      mode,
      compareView: mode === 'edit' ? 'edited' : state.compareView,
    })),
  setCompareView: (compareView) =>
    set((state) => ({
      compareView,
      viewMode: state.viewMode === 'stream' ? 'dom' : state.viewMode,
    })),
  setViewMode: (viewMode) => set({ viewMode }),
  openOriginalLive: async () => {
    const { session } = get();
    set({ viewMode: 'stream', compareView: 'original', selectedElement: null });
    if (session) {
      try {
        const { data } = await api.get(`/browser/sessions/${session._id}/frame`);
        if (data?.frame) {
          set({
            streamFrame: data.frame,
            activePageUrl: data.url || get().activePageUrl,
          });
        }
      } catch {
        // Non-fatal: polling in PreviewCanvas will retry
      }
    }
  },
  switchToEditMode: async () => {
    const { viewMode, session } = get();
    if (viewMode === 'stream' && session) {
      await get().captureCurrentPage();
      return;
    }
    set({ viewMode: 'dom', compareView: 'edited', mode: 'edit' });
  },
  setRightTab: (rightTab) => set({ rightTab }),
  setSelectedElement: (selectedElement) => set({ selectedElement }),
  setStreamFrame: (streamFrame, url) =>
    set((state) => ({
      streamFrame,
      activePageUrl: url && state.viewMode === 'stream' ? url : state.activePageUrl,
    })),

  updateProjectName: async (name) => {
    const { project } = get();
    if (!project) return;
    const { data } = await api.patch(`/projects/${project._id}`, { name });
    set({ project: data.project });
  },

  applyChange: ({ elementId, elementFingerprint, type, originalValue, proposedValue, label }) => {
    const { patches, undoStack, activePageId, activePageUrl } = get();
    const prevSnapshot = patches.map((p) => ({ ...p }));
    const nextUndo = [
      ...undoStack.slice(-49),
      {
        label: label || `Edit ${type}`,
        timestamp: new Date().toISOString(),
        patches: prevSnapshot,
      },
    ];

    // Coalesce repeated style/layout/text edits on the same element + type for clean history,
    // except 'move' which is sequential
    let nextPatches;
    const existingIdx =
      type !== 'move'
        ? patches.findIndex(
            (p) => p.elementId === elementId && p.pageUrl === activePageUrl && p.type === type
          )
        : -1;

    if (existingIdx >= 0) {
      const existing = patches[existingIdx];
      const mergedProposed =
        type === 'style' || type === 'layout' || type === 'visibility'
          ? { ...(existing.proposedValue || {}), ...(proposedValue || {}) }
          : proposedValue;

      const updated = {
        ...existing,
        proposedValue: mergedProposed,
        updatedAt: new Date().toISOString(),
      };
      nextPatches = [...patches];
      nextPatches[existingIdx] = updated;
    } else {
      nextPatches = [
        ...patches,
        {
          clientId: makeClientId(),
          pageId: activePageId,
          pageUrl: activePageUrl,
          elementId,
          elementFingerprint,
          type,
          originalValue,
          proposedValue,
          createdAt: new Date().toISOString(),
        },
      ];
    }

    set({
      patches: nextPatches,
      undoStack: nextUndo,
      redoStack: [],
      saveStatus: 'unsaved',
    });

    get().scheduleAutosave();
  },

  removePatch: (clientIdOrId) => {
    const { patches, undoStack } = get();
    const nextUndo = [
      ...undoStack.slice(-49),
      {
        label: 'Remove change',
        timestamp: new Date().toISOString(),
        patches: patches.map((p) => ({ ...p })),
      },
    ];
    const nextPatches = patches.filter((p) => (p.clientId || p._id) !== clientIdOrId);
    set({ patches: nextPatches, undoStack: nextUndo, redoStack: [], saveStatus: 'unsaved' });
    get().scheduleAutosave();
  },

  undo: () => {
    const { undoStack, redoStack, patches } = get();
    if (undoStack.length === 0) return;
    const prevEntry = undoStack[undoStack.length - 1];
    const nextUndo = undoStack.slice(0, -1);
    const nextRedo = [
      ...redoStack,
      {
        label: prevEntry.label,
        timestamp: new Date().toISOString(),
        patches: patches.map((p) => ({ ...p })),
      },
    ];
    set({
      patches: prevEntry.patches,
      undoStack: nextUndo,
      redoStack: nextRedo,
      saveStatus: 'unsaved',
    });
    get().scheduleAutosave();
  },

  redo: () => {
    const { undoStack, redoStack, patches } = get();
    if (redoStack.length === 0) return;
    const nextEntry = redoStack[redoStack.length - 1];
    const nextRedo = redoStack.slice(0, -1);
    const nextUndo = [
      ...undoStack,
      {
        label: nextEntry.label,
        timestamp: new Date().toISOString(),
        patches: patches.map((p) => ({ ...p })),
      },
    ];
    set({
      patches: nextEntry.patches,
      undoStack: nextUndo,
      redoStack: nextRedo,
      saveStatus: 'unsaved',
    });
    get().scheduleAutosave();
  },

  scheduleAutosave: () => {
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      get().savePatchesNow();
    }, 850);
  },

  savePatchesNow: async () => {
    const { project, patches, session } = get();
    if (!project) return;
    if (autosaveTimer) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }

    set({ saveStatus: 'saving' });
    try {
      const payload = patches.map((p) => ({
        pageId: p.pageId || null,
        pageUrl: p.pageUrl,
        clientId: p.clientId || makeClientId(),
        elementId: p.elementId,
        elementFingerprint: p.elementFingerprint,
        type: p.type,
        originalValue: p.originalValue,
        proposedValue: p.proposedValue,
      }));

      const { data } = await api.post(`/projects/${project._id}/changes`, {
        replaceAll: true,
        changes: payload,
      });

      set({
        patches: (data.changes || []).map((c) => ({ ...c, clientId: c.clientId || c._id })),
        saveStatus: 'saved',
        lastSavedAt: new Date().toISOString(),
        project: { ...project, changesCount: data.changesCount },
      });

      // Replay on isolated Playwright worker to keep thumbnail & unresolved state synced
      if (session) {
        api
          .post(`/browser/sessions/${session._id}/replay`)
          .then(({ data: replayData }) => {
            if (replayData.frame) set({ streamFrame: replayData.frame });
          })
          .catch(() => {});
      }
    } catch {
      set({ saveStatus: 'error' });
    }
  },

  createRevision: async (label) => {
    const { project } = get();
    if (!project) return null;
    await get().savePatchesNow();
    const { data } = await api.post(`/projects/${project._id}/revisions`, { label });
    set((state) => ({ revisions: [data.revision, ...state.revisions] }));
    return data.revision;
  },

  restoreRevision: async (revisionId) => {
    const { project, patches, undoStack } = get();
    if (!project) return;
    const { data } = await api.post(`/projects/${project._id}/revisions/${revisionId}/restore`);
    set({
      undoStack: [
        ...undoStack.slice(-49),
        {
          label: 'Before revision restore',
          timestamp: new Date().toISOString(),
          patches: patches.map((p) => ({ ...p })),
        },
      ],
      redoStack: [],
      patches: (data.changes || []).map((c) => ({ ...c, clientId: c.clientId || c._id })),
      saveStatus: 'saved',
    });
  },

  uploadAsset: async (file) => {
    const { project } = get();
    if (!project) return null;
    const formData = new FormData();
    formData.append('projectId', project._id);
    formData.append('file', file);
    const { data } = await api.post('/assets/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    set((state) => ({ assets: [data.asset, ...state.assets] }));
    return data.asset;
  },

  closeSession: async () => {
    const { session } = get();
    if (session) {
      await api.delete(`/browser/sessions/${session._id}`).catch(() => {});
      set({ session: null });
    }
  },
}));
