/**
 * Canonical project store backed by the device file system (expo-file-system).
 *
 * The filesystem project package is the single source of truth. Each project
 * lives in its own directory:
 *
 *   {baseDir}/{projectId}/
 *     project.json        — the full ProjectPackage (source of truth)
 *     project.json.bak    — last known-good checkpoint (recovery)
 *     project.json.tmp    — in-flight write candidate (transient)
 *     assets/             — imported media owned by the project
 *     thumbnails/         — generated thumbnails
 *     proxies/            — video proxies (future)
 *     waveforms/          — waveform cache (future)
 *
 * AsyncStorage holds only a lightweight index for fast listing — it is never
 * the source of truth.
 *
 * Atomic checkpointing protocol (no data-loss window):
 *   1. Write payload to `project.json.tmp`.
 *   2. Verify the temp file by reading it back and schema-validating.
 *   3. If `project.json` exists, rename it → `project.json.bak`.
 *   4. Rename `project.json.tmp` → `project.json`.
 *   5. Retain `project.json.bak` as the previous known-good checkpoint.
 *   6. On load, if `project.json` is missing/corrupt, recover from `.bak`.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';

import { createStableId } from '../../../utils/createStableId';
import { namespaceT } from '../../../i18n/i18n';
import type { CreatorDocument } from './composition';
import { createEmptyDocument } from './composition';
import { migrateProject } from './ProjectMigrations';
import { validateProject } from './ProjectSchema';
import type {
  ProjectIndexEntry,
  ProjectPackage,
  ProjectType,
} from './projectTypes';
import { PROJECT_SCHEMA_VERSION } from './projectTypes';

/** AsyncStorage key for the lightweight project index. */
const PROJECT_INDEX_KEY = '@thryftverse/creator/project_index';

function projectIndexKey(baseDir: string, defaultBaseDir: string): string {
  // Preserve the existing key for the canonical store so existing installs
  // retain their index. Explicitly rooted stores (for example, isolated
  // workspaces) must not share that index with one another.
  return baseDir === defaultBaseDir
    ? PROJECT_INDEX_KEY
    : `${PROJECT_INDEX_KEY}:${encodeURIComponent(baseDir)}`;
}

// Project packages are shared by every ProjectStore instance. Keep each
// read-modify-write and destructive operation in one per-project queue.
const projectMutationTails = new Map<string, Promise<void>>();
const deletedProjectKeys = new Set<string>();

function serializeProjectMutation<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = projectMutationTails.get(key) ?? Promise.resolve();
  const result = previous.then(operation, operation);
  const tail = result.then(() => undefined, () => undefined);
  projectMutationTails.set(key, tail);
  void tail.then(() => {
    if (projectMutationTails.get(key) === tail) projectMutationTails.delete(key);
  });
  return result;
}

// AsyncStorage is shared by every ProjectStore instance. Serialize its
// read-modify-write index operations at module scope so concurrent creates,
// saves, deletes, and rebuilds cannot clobber one another's entries.
const indexMutationTails = new Map<string, Promise<void>>();

function serializeIndexMutation<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = indexMutationTails.get(key) ?? Promise.resolve();
  const result = previous.then(operation, operation);
  const tail = result.then(() => undefined, () => undefined);
  indexMutationTails.set(key, tail);
  void tail.then(() => {
    if (indexMutationTails.get(key) === tail) indexMutationTails.delete(key);
  });
  return result;
}

export class ProjectStore {
  private baseDir: string;
  private indexKey: string;
  private assertCurrent: () => void;

  /**
   * @param baseDir Absolute `file://` URI of the creator projects root.
   *                Defaults to `{documentDirectory}creator_projects/`.
   */
  constructor(baseDir?: string, options: { assertCurrent?: () => void } = {}) {
    const docDir = Paths.document.uri;
    const defaultBaseDir = `${docDir}${docDir.endsWith('/') ? '' : '/'}creator_projects/`;
    this.baseDir = baseDir ?? defaultBaseDir;
    this.indexKey = projectIndexKey(this.baseDir, defaultBaseDir);
    this.assertCurrent = options.assertCurrent ?? (() => {});
  }

  // ── Initialization ────────────────────────────────────────────────

  /** Initialize the store directory structure (idempotent). */
  async init(): Promise<void> {
    this.assertCurrent();
    const base = new Directory(this.baseDir);
    if (!base.exists) {
      base.create({ intermediates: true, idempotent: true });
    }
  }

  // ── Project lifecycle ─────────────────────────────────────────────

  /**
   * Create a new project directory + empty package and persist it.
   * The project is seeded with an empty CompositionDocument of the given
   * type and registered in the AsyncStorage index.
   */
  async createProject(
    type: ProjectType,
    options?: { name?: string; folderId?: string },
  ): Promise<ProjectPackage> {
    this.assertCurrent();
    await this.init();
    const projectId = createStableId('proj');
    const now = Date.now();
    const composition: CreatorDocument = createEmptyDocument(type);
    // Use the composition's id as the projectId for traceability.
    composition.id = projectId;

    const name = options?.name ?? namespaceT('creator')('entry.untitledType', { type: namespaceT('creator')(`draftList.type${type === 'poster' ? 'Poster' : 'Look'}`) });

    const project: ProjectPackage = {
      version: PROJECT_SCHEMA_VERSION,
      projectId,
      name,
      createdAt: now,
      updatedAt: now,
      composition,
      assets: {},
      ...(options?.folderId ? { folderId: options.folderId } : {}),
    };

    // Create the project directory + subdirectories.
    this.ensureProjectDirs(projectId);

    if (!await this.saveProject(project, { allowCreate: true })) {
      throw new Error(namespaceT('creator')('drafts.error.persistProject'));
    }
    return project;
  }

  /**
   * Load a project package from disk with full recovery semantics.
   *
   * 1. Try `project.json` — parse, migrate, validate.
   * 2. If missing/corrupt/invalid, try `project.json.bak`.
   * 3. If both fail, return `null`.
   *
   * Every load runs schema validation. If migration returns `unsupported`,
   * the project is not loaded (the caller is informed via `null` and a
   * warning is logged).
   */
  async loadProject(projectId: string): Promise<ProjectPackage | null> {
    this.assertCurrent();
    return this.loadProjectUnlocked(projectId);
  }

  private async loadProjectUnlocked(
    projectId: string,
    restoreRecovery = true,
  ): Promise<ProjectPackage | null> {
    this.assertCurrent();
    if (deletedProjectKeys.has(this.projectMutationKey(projectId))) return null;
    const jsonFile = new File(this.getProjectJsonPath(projectId));
    const bakFile = new File(this.getProjectBakPath(projectId));

    // Step 1: Try primary.
    const primary = await this.tryLoadFile(jsonFile);
    this.assertCurrent();
    if (primary) return primary;

    // Step 2: Try backup.
    console.warn(
      `[ProjectStore] Primary project.json missing/corrupt for ${projectId}; attempting .bak recovery.`,
    );
    const backup = await this.tryLoadFile(bakFile);
    this.assertCurrent();
    if (backup) {
      // Restore: write the recovered project back to project.json.
      if (restoreRecovery) await this.saveProject(backup);
      return backup;
    }

    return null;
  }

  /**
   * Save a project package using the atomic checkpointing protocol.
   *
   * This is the ONLY write path. It guarantees:
   * - No window where both the primary and backup are missing.
   * - The temp file is verified before promotion.
   * - The previous good checkpoint is preserved as `.bak` until the new
   *   one is confirmed.
   *
   * `saveProject` accepts a complete package snapshot. It rejects snapshots
   * older than the persisted revision; callers applying an edit to an earlier
   * load should use `updateProject` instead. `allowCreate` is for explicit
   * first saves and intentional draft recreation after deletion.
   *
   * @returns `true` if the save succeeded, `false` if the snapshot is stale,
   *          verification failed, or the project was deleted.
   */
  async saveProject(
    project: ProjectPackage,
    options: { allowCreate?: boolean } = {},
  ): Promise<boolean> {
    this.assertCurrent();
    // Capture the full package at call time. A caller may keep editing its
    // in-memory object while this save waits behind another project write.
    const snapshot = JSON.parse(JSON.stringify(project)) as ProjectPackage;
    const allowCreate = options.allowCreate === true;
    const key = this.projectMutationKey(snapshot.projectId);
    return serializeProjectMutation(key, async () => {
      this.assertCurrent();
      const isExplicitRecreation = deletedProjectKeys.has(key);
      if (deletedProjectKeys.has(key)) {
        if (!allowCreate) return false;
      }
      const projectDir = new Directory(this.getProjectDir(snapshot.projectId));
      if (!projectDir.exists && !allowCreate) return false;
      const saved = await this.saveProjectUnlocked(snapshot);
      this.assertCurrent();
      if (saved && isExplicitRecreation) deletedProjectKeys.delete(key);
      if (saved) project.updatedAt = snapshot.updatedAt;
      return saved;
    });
  }

  /**
   * Atomically load, mutate, and persist a package. The callback runs while
   * the project lock is held, so concurrent asset imports, metadata edits,
   * and removals cannot overwrite one another with stale snapshots.
   */
  async updateProject(
    projectId: string,
    update: (project: ProjectPackage) => void | Promise<void>,
  ): Promise<ProjectPackage | null> {
    const key = this.projectMutationKey(projectId);
    return serializeProjectMutation(key, async () => {
      this.assertCurrent();
      if (deletedProjectKeys.has(key)) return null;
      const project = await this.loadProjectUnlocked(projectId, false);
      this.assertCurrent();
      if (!project || deletedProjectKeys.has(key)) return null;
      await update(project);
      this.assertCurrent();
      const saved = await this.saveProjectUnlocked(project);
      this.assertCurrent();
      if (deletedProjectKeys.has(key) || !saved) return null;
      return project;
    });
  }

  /** Implementation shared by the serialized save and update paths. */
  private async saveProjectUnlocked(project: ProjectPackage): Promise<boolean> {
    this.assertCurrent();
    const projectDir = new Directory(this.getProjectDir(project.projectId));
    if (!projectDir.exists) {
      projectDir.create({ intermediates: true, idempotent: true });
    }

    const finalFile = new File(projectDir, 'project.json');
    const tmpFile = new File(projectDir, 'project.json.tmp');
    const bakFile = new File(projectDir, 'project.json.bak');

    // Reject stale whole-package snapshots. Callers that need to update a
    // package loaded earlier should use updateProject so their changes apply
    // to the latest package instead of replacing newer asset mutations.
    const current = finalFile.exists ? await this.tryLoadFile(finalFile) : null;
    this.assertCurrent();
    if (current && project.updatedAt < current.updatedAt) return false;

    const now = Math.max(Date.now(), (current?.updatedAt ?? 0) + 1);
    const payload = JSON.stringify({
      ...project,
      version: PROJECT_SCHEMA_VERSION,
      updatedAt: now,
    });

    // Step 1: Write to temp file (overwrite any stale temp).
    if (tmpFile.exists) {
      tmpFile.delete();
    }
    tmpFile.create({ overwrite: true });
    tmpFile.write(payload);

    // Step 2: Verify the temp file by reading it back and validating.
    const verified = this.verifyTempFile(tmpFile);
    this.assertCurrent();
    if (!verified) {
      // Verification failed — clean up the temp, leave the primary intact.
      try {
        if (tmpFile.exists) tmpFile.delete();
      } catch {
        // Non-fatal.
      }
      console.warn(
        `[ProjectStore] Temp file verification failed for ${project.projectId}; save aborted, primary intact.`,
      );
      return false;
    }

    // Step 3: Rename current primary → backup (if it exists).
    if (finalFile.exists && this.verifyTempFile(finalFile)) {
      try {
        finalFile.moveSync(bakFile, { overwrite: true });
      } catch (err) {
        // If we can't move the primary to backup, the primary is still
        // intact. Abort the save rather than risk losing it.
        console.warn(
          `[ProjectStore] Failed to checkpoint primary→bak for ${project.projectId}:`,
          err,
        );
        try {
          if (tmpFile.exists) tmpFile.delete();
        } catch {
          // Non-fatal.
        }
        return false;
      }
    }

    // Step 4: Rename temp → primary.
    try {
      // File.moveSync updates the source File's URI. `finalFile` now points
      // at .bak after step 3, so construct a fresh primary destination.
      tmpFile.moveSync(new File(projectDir, 'project.json'), { overwrite: true });
    } catch (err) {
      // Critical: temp→primary failed. Try to restore from backup.
      console.error(
        `[ProjectStore] CRITICAL: temp→primary rename failed for ${project.projectId}:`,
        err,
      );
      if (bakFile.exists) {
        try {
          bakFile.moveSync(new File(projectDir, 'project.json'), { overwrite: true });
          console.warn(
            `[ProjectStore] Restored primary from .bak after failed rename for ${project.projectId}.`,
          );
        } catch {
          // Both primary and backup are now missing — data loss.
          console.error(
            `[ProjectStore] FATAL: Could not restore from .bak for ${project.projectId}.`,
          );
        }
      }
      return false;
    }

    // Keep the previous checkpoint: corruption discovered on the next launch
    // must still have a recoverable .bak. The next successful save replaces it.

    // Step 6: Update the AsyncStorage index.
    project.updatedAt = now;
    await this.updateIndex({ ...project, updatedAt: now });
    this.assertCurrent();

    return true;
  }

  // ── Listing & deletion ────────────────────────────────────────────

  /**
   * List all projects from the AsyncStorage index (fast, no disk reads).
   * The index is kept in sync on every save/create/delete.
   */
  async listProjects(): Promise<ProjectIndexEntry[]> {
    this.assertCurrent();
    const raw = await AsyncStorage.getItem(this.indexKey);
    this.assertCurrent();
    if (!raw) return [];
    // An unreadable index is not an empty index. Returning [] here would let
    // the next save silently overwrite it, hiding every other project.
    const items = JSON.parse(raw) as ProjectIndexEntry[];
    if (!Array.isArray(items)) throw new Error('Invalid creator project index');
    return items.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /**
   * Rebuild the AsyncStorage index from disk by scanning all project
   * directories. Use this on startup if the index is suspected to be
   * stale or after a crash recovery.
   */
  async rebuildIndex(): Promise<ProjectIndexEntry[]> {
    this.assertCurrent();
    return serializeIndexMutation(this.indexKey, async () => {
      this.assertCurrent();
      const base = new Directory(this.baseDir);
      if (!base.exists) return [];

      const entries: ProjectIndexEntry[] = [];
      for (const child of base.list()) {
        if (!(child instanceof Directory)) continue;
        const jsonFile = new File(child, 'project.json');
        if (!jsonFile.exists) continue;
        try {
          const raw = await jsonFile.text();
          this.assertCurrent();
          const parsed = JSON.parse(raw) as Partial<ProjectPackage>;
          if (
            parsed &&
            typeof parsed.projectId === 'string' &&
            typeof parsed.name === 'string' &&
            typeof parsed.updatedAt === 'number'
          ) {
            entries.push({
              projectId: parsed.projectId,
              name: parsed.name,
              updatedAt: parsed.updatedAt,
              thumbnailAssetId: parsed.thumbnailAssetId,
              folderId: parsed.folderId ?? undefined,
            });
          }
        } catch {
          // Skip corrupt project directories.
        }
      }
      entries.sort((a, b) => b.updatedAt - a.updatedAt);
      await AsyncStorage.setItem(this.indexKey, JSON.stringify(entries));
      this.assertCurrent();
      return entries;
    });
  }

  /** Delete a project and its entire directory. Removes from the index. */
  async deleteProject(projectId: string): Promise<void> {
    const key = this.projectMutationKey(projectId);
    await serializeProjectMutation(key, async () => {
      this.assertCurrent();
      const projectDir = new Directory(this.getProjectDir(projectId));
      if (projectDir.exists) projectDir.delete();
      // Record only after the filesystem delete succeeds. A later ordinary
      // save is rejected, while an explicit allowCreate save can restore an
      // intentionally recreated draft with the same stable ID.
      deletedProjectKeys.add(key);
      await this.removeFromIndex(projectId);
      this.assertCurrent();
    });
  }

  // ── Path helpers ──────────────────────────────────────────────────

  /** Get the project directory path for a projectId. */
  getProjectDir(projectId: string): string {
    if (!/^[A-Za-z0-9_-]+$/.test(projectId)) {
      throw new Error('Invalid project ID');
    }
    return `${this.baseDir}${projectId}/`;
  }

  /** Get the project.json path for a projectId. */
  getProjectJsonPath(projectId: string): string {
    return `${this.getProjectDir(projectId)}project.json`;
  }

  /** Get the project.json.bak path for a projectId. */
  getProjectBakPath(projectId: string): string {
    return `${this.getProjectDir(projectId)}project.json.bak`;
  }

  /** Get the assets directory path for a project. */
  getAssetsDir(projectId: string): string {
    return `${this.getProjectDir(projectId)}assets/`;
  }

  /** Get the thumbnails directory path for a project. */
  getThumbnailsDir(projectId: string): string {
    return `${this.getProjectDir(projectId)}thumbnails/`;
  }

  /** Get the video proxies directory path for a project. */
  getProxiesDir(projectId: string): string {
    return `${this.getProjectDir(projectId)}proxies/`;
  }

  /** Get the waveforms directory path for a project. */
  getWaveformsDir(projectId: string): string {
    return `${this.getProjectDir(projectId)}waveforms/`;
  }

  /** Get the base directory path. */
  getBaseDir(): string {
    return this.baseDir;
  }

  private projectMutationKey(projectId: string): string {
    return `${this.getBaseDir()}\u0000${projectId}`;
  }

  // ── Garbage collection ────────────────────────────────────────────

  /**
   * Garbage collection: remove project directories that are not in the
   * provided keep-list of ids. Returns the ids that were removed.
   *
   * If `keepIds` is omitted, no projects are removed (safety default —
   * callers must explicitly opt in by passing the live set).
   */
  async gc(keepIds?: string[]): Promise<string[]> {
    this.assertCurrent();
    if (!keepIds) return [];
    const base = new Directory(this.baseDir);
    if (!base.exists) return [];

    const keep = new Set(keepIds);
    const removed: string[] = [];
    for (const child of base.list()) {
      if (!(child instanceof Directory)) continue;
      if (keep.has(child.name)) continue;
      try {
        child.delete();
        removed.push(child.name);
      } catch {
        // Ignore individual failures; report what we removed.
      }
    }
    return removed;
  }

  // ── Internal helpers ──────────────────────────────────────────────

  /**
   * Attempt to load, migrate, and validate a project from a single file.
   * Returns the validated project or `null`.
   */
  private async tryLoadFile(file: File): Promise<ProjectPackage | null> {
    this.assertCurrent();
    if (!file.exists) return null;
    let raw: string;
    try {
      raw = await file.text();
    } catch (err) {
      console.warn(
        `[ProjectStore] Failed to read project file:`,
        err,
      );
      return null;
    }
    // Scope-fence failures must not be converted to an unreadable project.
    this.assertCurrent();
    try {
      const parsed = JSON.parse(raw);
      const result = migrateProject(parsed);
      if (result.status === 'ok') {
        return result.project;
      }
      if (result.status === 'unsupported') {
        console.warn(
          `[ProjectStore] Project unsupported: v${result.fromVersion}→v${result.toVersion}. Not loading.`,
        );
        return null;
      }
      if (result.status === 'recovery-needed') {
        console.warn(
          `[ProjectStore] Project recovery-needed: ${result.reason}`,
        );
        return null;
      }
      return null;
    } catch (err) {
      console.warn(
        `[ProjectStore] Failed to parse project file:`,
        err,
      );
      return null;
    }
  }

  /**
   * Verify a temp file by reading it back and running schema validation.
   * Returns `true` if the file is valid.
   */
  private verifyTempFile(tmpFile: File): boolean {
    try {
      const raw = tmpFile.textSync();
      const parsed = JSON.parse(raw);
      return validateProject(parsed) !== null;
    } catch (err) {
      console.warn('[ProjectStore] Temp file verification error:', err);
      return false;
    }
  }

  /**
   * Ensure all project subdirectories exist.
   */
  private ensureProjectDirs(projectId: string): void {
    const dirs = [
      this.getProjectDir(projectId),
      this.getAssetsDir(projectId),
      this.getThumbnailsDir(projectId),
      this.getProxiesDir(projectId),
      this.getWaveformsDir(projectId),
    ];
    for (const dirPath of dirs) {
      const dir = new Directory(dirPath);
      if (!dir.exists) {
        dir.create({ intermediates: true, idempotent: true });
      }
    }
  }

  // ── AsyncStorage index management ──────────────────────────────────

  /**
   * Update (or insert) a single entry in the AsyncStorage index.
   */
  private async updateIndex(project: ProjectPackage): Promise<void> {
    this.assertCurrent();
    await serializeIndexMutation(this.indexKey, async () => {
      this.assertCurrent();
      const entries = await this.listProjects();
      const entry: ProjectIndexEntry = {
        projectId: project.projectId,
        name: project.name,
        updatedAt: project.updatedAt,
        thumbnailAssetId: project.thumbnailAssetId,
        folderId: project.folderId ?? undefined,
      };
      const idx = entries.findIndex((e) => e.projectId === entry.projectId);
      if (idx >= 0) {
        entries[idx] = entry;
      } else {
        entries.push(entry);
      }
      await AsyncStorage.setItem(this.indexKey, JSON.stringify(entries));
      this.assertCurrent();
    });
  }

  /**
   * Remove a project from the AsyncStorage index.
   */
  private async removeFromIndex(projectId: string): Promise<void> {
    this.assertCurrent();
    await serializeIndexMutation(this.indexKey, async () => {
      this.assertCurrent();
      const entries = await this.listProjects();
      const filtered = entries.filter((e) => e.projectId !== projectId);
      await AsyncStorage.setItem(this.indexKey, JSON.stringify(filtered));
      this.assertCurrent();
    });
  }
}
