import { createHash, randomBytes } from 'node:crypto';
import { catalogEntryFromSummary, type CatalogEntry } from './catalog.js';
import { summarizeShareModel } from './validateShare.js';

interface PublicationStore {
  saveModel: (id: string, raw: string) => Promise<void>;
  listModel: (entry: CatalogEntry) => Promise<void>;
}

/** A retry can only address the same file with its original visibility choice. */
export async function publishShare(
  validated: { raw: string; model: Parameters<typeof summarizeShareModel>[1] },
  request: { listPublic: boolean; publicationKey?: string },
  storage: PublicationStore,
) {
  const publicationKey = request.publicationKey ?? randomBytes(16).toString('hex');
  const id = createHash('sha256')
    .update(JSON.stringify([publicationKey, request.listPublic, validated.raw]))
    .digest('base64url').slice(0, 16);
  await storage.saveModel(id, validated.raw);
  let listed = false;
  if (request.listPublic) {
    try {
      await storage.listModel(catalogEntryFromSummary(id, summarizeShareModel(id, validated.model)));
      listed = true;
    } catch {
      // The public URL already exists; the caller can retry with the same receipt.
    }
  }
  return { id, listed, listingPending: request.listPublic && !listed, publicationKey };
}
