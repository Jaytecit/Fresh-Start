/**
 * Default / bundled models library.
 * Product ships with no bundled bodies — users save their own.
 */
import type { AppearanceRig } from '../appearance/types';
import type { CreatureDesign } from '../creature/types';

export interface BundledModel {
  id: string;
  displayName: string;
  design: CreatureDesign;
  appearance: AppearanceRig;
  tags: string[];
}

export const BUNDLED_MODELS: BundledModel[] = [];

export function getBundledModel(id: string): BundledModel | undefined {
  return BUNDLED_MODELS.find((m) => m.id === id);
}
