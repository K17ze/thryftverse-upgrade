import { File } from 'expo-file-system';
import type { CreatorDocument, CreatorLayer } from './composition';
import { AssetRegistry } from './AssetRegistry';
import { ProjectStore } from './ProjectStore';
import { PROJECT_SCHEMA_VERSION, type AssetMediaType, type ProjectPackage } from './projectTypes';
import { isLocalUri, walkMediaReferences } from './mediaReferenceWalker';
import { namespaceT } from '../../../i18n/i18n';

/** Persist the editable document and its local media in the same project. */
export async function persistOwnedDraft(
  document: CreatorDocument,
  store = new ProjectStore(),
): Promise<CreatorDocument> {
  await store.init();
  const existing = await store.loadProject(document.id);
  let project: ProjectPackage = existing ?? {
    projectId: document.id,
    version: PROJECT_SCHEMA_VERSION,
    name: document.metadata.title || 'Untitled',
    composition: document,
    assets: {},
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  const registry = new AssetRegistry(store);
  const uris = new Map<string, AssetMediaType>();
  for (const ref of walkMediaReferences(document)) {
    if (isLocalUri(ref.uri)) uris.set(ref.uri, ref.role === 'mask' ? 'mask' : ref.mediaType);
  }
  for (const entry of Object.values(document.assetRegistry ?? {})) {
    if (isLocalUri(entry.uri)) uris.set(entry.uri, entry.type);
  }
  for (const page of document.pages) {
    for (const layer of page.layers) {
      if (layer.type === 'gif') {
        for (const uri of [layer.payload.gifUrl, layer.payload.stillUrl]) {
          if (uri && isLocalUri(uri)) uris.set(uri, 'image');
        }
      } else if (layer.type === 'music') {
        for (const [uri, type] of [
          [layer.payload.previewUrl, 'audio'],
          [layer.payload.artworkUrl, 'image'],
        ] as const) {
          if (uri && isLocalUri(uri)) uris.set(uri, type);
        }
      }
    }
  }

  const replacements = new Map<string, string>();
  try {
    if (!existing && !await store.saveProject(project, { allowCreate: true })) throw new Error(namespaceT('creator')('drafts.error.create'));
    for (const [uri, type] of uris) {
      const owned = Object.values(project.assets).find((asset) =>
        asset.sourceUri === uri || registry.getAssetUri(document.id, asset.localPath) === uri,
      );
      const ownedUri = owned ? registry.getAssetUri(document.id, owned.localPath) : null;
      if (ownedUri && new File(ownedUri).exists) {
        replacements.set(uri, ownedUri);
        continue;
      }
      const assetId = await registry.importAsset(document.id, uri, { type, source: 'gallery' });
      if (!assetId) throw new Error(namespaceT('creator')('drafts.error.preserveMedia'));
      const updated = await store.loadProject(document.id);
      const asset = updated?.assets[assetId];
      if (!updated || !asset) throw new Error(namespaceT('creator')('drafts.error.registerMedia'));
      project = updated;
      replacements.set(uri, registry.getAssetUri(document.id, asset.localPath));
    }
    const ownedDocument = replaceMediaUris(document, replacements);
    const updated = await store.updateProject(document.id, (current) => {
      current.name = document.metadata.title || 'Untitled';
      current.composition = ownedDocument;
    });
    if (!updated) throw new Error(namespaceT('creator')('drafts.error.persist'));
    return ownedDocument;
  } catch (error) {
    if (!existing) {
      // An incomplete first save must not reopen as a successfully saved draft.
      await store.deleteProject(document.id).catch(() => {});
    }
    throw error;
  }
}

function replaceMediaUris(doc: CreatorDocument, replacements: Map<string, string>): CreatorDocument {
  const replace = (uri: string) => replacements.get(uri) ?? uri;
  const optional = (uri: string | undefined) => uri === undefined ? undefined : replace(uri);
  return {
    ...doc,
    canvas: {
      ...doc.canvas,
      background: (doc.canvas.background.type === 'image' || doc.canvas.background.type === 'blur') && typeof doc.canvas.background.value === 'string'
        ? { ...doc.canvas.background, value: replace(doc.canvas.background.value) }
        : doc.canvas.background,
    },
    ...(doc.assetRegistry ? {
      assetRegistry: Object.fromEntries(Object.entries(doc.assetRegistry).map(([id, asset]) =>
        [id, { ...asset, uri: replace(asset.uri) }],
      )),
    } : {}),
    pages: doc.pages.map((page) => ({
      ...page,
      layers: page.layers.map((layer): CreatorLayer => {
        const base = { ...layer, maskRef: optional(layer.maskRef) };
        switch (layer.type) {
          case 'media': return { ...base, type: layer.type, payload: {
            ...layer.payload, mediaUri: replace(layer.payload.mediaUri),
            thumbnailUri: optional(layer.payload.thumbnailUri),
            // The chroma-key backdrop is a media-bearing field walked by
            // mediaReferenceWalker — it must move into project storage
            // with the rest of the layer's media.
            greenScreen: layer.payload.greenScreen
              ? { ...layer.payload.greenScreen, backgroundUri: replace(layer.payload.greenScreen.backgroundUri) }
              : layer.payload.greenScreen,
          } };
          case 'product': return { ...base, type: layer.type, payload: {
            ...layer.payload, snapshotImageUrl: optional(layer.payload.snapshotImageUrl),
          } };
          case 'gif': return { ...base, type: layer.type, payload: {
            ...layer.payload, gifUrl: replace(layer.payload.gifUrl), stillUrl: optional(layer.payload.stillUrl),
          } };
          case 'music': return { ...base, type: layer.type, payload: {
            ...layer.payload, previewUrl: optional(layer.payload.previewUrl), artworkUrl: optional(layer.payload.artworkUrl),
          } };
          // A `look` layer's snapshotImageUrl is a media-bearing field the
          // walker emits (role 'look-snapshot') and the publish coverage
          // gate checks. Without this case a local look-snapshot URI would
          // survive persistence untouched — the draft would reopen with a
          // dead picker grant and publication would reject it as a local
          // URI even though every other media field was promoted.
          case 'look': return { ...base, type: layer.type, payload: {
            ...layer.payload, snapshotImageUrl: optional(layer.payload.snapshotImageUrl),
          } };
          default: return base;
        }
      }),
    })),
  };
}
