/**
 * Terrain Materials Registry — server-side authoritative store.
 *
 * Manages:
 *   - Material categories (Surface, Liquid, Hazard, etc.)
 *   - Material types (grass, lava, ice, etc.) with condition associations
 *   - Conditions (difficult, burning, acid, etc.) — notice-only, no mechanics
 *   - Terrain index → material mapping
 *
 * On token movement, the server looks up the destination cell's terrain index,
 * resolves it to a material, and emits NOTICE events for each condition.
 */

import type {
  MaterialCategory,
  MaterialType,
  Condition,
  MaterialsRegistrySnapshot,
} from "@dnd-map/shared";
import {
  DEFAULT_MATERIAL_CATEGORIES,
  DEFAULT_MATERIAL_TYPES,
  DEFAULT_CONDITIONS,
} from "@dnd-map/shared";

// ---------------------------------------------------------------------------
// Materials Registry
// ---------------------------------------------------------------------------

export class MaterialsRegistry {
  private categories: Map<string, MaterialCategory> = new Map();
  private types: Map<string, MaterialType> = new Map();
  private conditions: Map<string, Condition> = new Map();
  /** terrain index (0-255) → materialId */
  private indexToMaterial: Map<number, string> = new Map();

  constructor() {
    this.loadDefaults();
  }

  // -----------------------------------------------------------------------
  // Initialization
  // -----------------------------------------------------------------------

  private loadDefaults(): void {
    for (const cat of DEFAULT_MATERIAL_CATEGORIES) {
      this.categories.set(cat.id, { ...cat });
    }
    for (const mt of DEFAULT_MATERIAL_TYPES) {
      this.types.set(mt.id, { ...mt });
    }
    for (const cond of DEFAULT_CONDITIONS) {
      this.conditions.set(cond.id, { ...cond });
    }

    // Default terrain index → material mappings (indices 1-15 from TERRAIN_COLORS)
    const defaultIndexMap: Record<number, string> = {
      1: "grass",
      2: "dirt",
      3: "shallow_water",
      4: "stone",
      5: "sand",
      6: "forest",
      7: "lava",
      8: "ice",
      9: "wood",
      10: "arcane",
      11: "dark_energy",
      12: "gold",
      13: "marble",
      14: "swamp",
      15: "fire",
    };
    for (const [idx, matId] of Object.entries(defaultIndexMap)) {
      this.indexToMaterial.set(Number(idx), matId);
    }
  }

  // -----------------------------------------------------------------------
  // Category CRUD
  // -----------------------------------------------------------------------

  getCategory(id: string): MaterialCategory | undefined {
    return this.categories.get(id);
  }

  getAllCategories(): MaterialCategory[] {
    return [...this.categories.values()].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  upsertCategory(cat: MaterialCategory): void {
    this.categories.set(cat.id, { ...cat });
  }

  deleteCategory(id: string): boolean {
    return this.categories.delete(id);
  }

  // -----------------------------------------------------------------------
  // Material Type CRUD
  // -----------------------------------------------------------------------

  getMaterialType(id: string): MaterialType | undefined {
    return this.types.get(id);
  }

  getAllMaterialTypes(): MaterialType[] {
    return [...this.types.values()];
  }

  getMaterialTypesByCategory(categoryId: string): MaterialType[] {
    return [...this.types.values()].filter((t) => t.categoryId === categoryId);
  }

  upsertMaterialType(mt: MaterialType): void {
    this.types.set(mt.id, { ...mt });
  }

  deleteMaterialType(id: string): boolean {
    // Also remove any index mappings pointing to this material
    for (const [idx, matId] of this.indexToMaterial) {
      if (matId === id) this.indexToMaterial.delete(idx);
    }
    return this.types.delete(id);
  }

  // -----------------------------------------------------------------------
  // Condition CRUD
  // -----------------------------------------------------------------------

  getCondition(id: string): Condition | undefined {
    return this.conditions.get(id);
  }

  getAllConditions(): Condition[] {
    return [...this.conditions.values()];
  }

  upsertCondition(cond: Condition): void {
    this.conditions.set(cond.id, { ...cond });
  }

  deleteCondition(id: string): boolean {
    return this.conditions.delete(id);
  }

  // -----------------------------------------------------------------------
  // Index → Material mapping
  // -----------------------------------------------------------------------

  assignMaterial(terrainIndex: number, materialId: string): void {
    if (terrainIndex < 0 || terrainIndex > 255) return;
    this.indexToMaterial.set(terrainIndex, materialId);
  }

  unassignMaterial(terrainIndex: number): void {
    this.indexToMaterial.delete(terrainIndex);
  }

  getMaterialForIndex(terrainIndex: number): MaterialType | undefined {
    const matId = this.indexToMaterial.get(terrainIndex);
    if (!matId) return undefined;
    return this.types.get(matId);
  }

  // -----------------------------------------------------------------------
  // Condition resolution — used on token movement
  // -----------------------------------------------------------------------

  /**
   * Given a terrain index, resolve all conditions that apply.
   * Returns empty array if no material assigned or no conditions.
   */
  resolveConditions(terrainIndex: number): Condition[] {
    const mat = this.getMaterialForIndex(terrainIndex);
    if (!mat || mat.conditionIds.length === 0) return [];
    const result: Condition[] = [];
    for (const condId of mat.conditionIds) {
      const cond = this.conditions.get(condId);
      if (cond) result.push(cond);
    }
    return result;
  }

  // -----------------------------------------------------------------------
  // Snapshot / Restore (for save/load)
  // -----------------------------------------------------------------------

  snapshot(): NonNullable<MaterialsRegistrySnapshot> {
    const indexToMaterial: Record<string, string> = {};
    for (const [k, v] of this.indexToMaterial) {
      indexToMaterial[String(k)] = v;
    }
    return {
      categories: this.getAllCategories(),
      types: this.getAllMaterialTypes(),
      conditions: this.getAllConditions(),
      indexToMaterial,
    };
  }

  loadFromSnapshot(snap: NonNullable<MaterialsRegistrySnapshot>): void {
    this.categories.clear();
    this.types.clear();
    this.conditions.clear();
    this.indexToMaterial.clear();

    for (const cat of snap.categories) {
      this.categories.set(cat.id, { ...cat });
    }
    for (const mt of snap.types) {
      this.types.set(mt.id, { ...mt });
    }
    for (const cond of snap.conditions) {
      this.conditions.set(cond.id, { ...cond });
    }
    for (const [k, v] of Object.entries(snap.indexToMaterial)) {
      this.indexToMaterial.set(Number(k), v);
    }
  }

  /** Reset to defaults. */
  reset(): void {
    this.categories.clear();
    this.types.clear();
    this.conditions.clear();
    this.indexToMaterial.clear();
    this.loadDefaults();
  }
}
