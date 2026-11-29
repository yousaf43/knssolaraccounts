import { supabase } from "@/integrations/supabase/client";

export interface DatasheetFile { id: string; inventoryId: string; filePath: string; fileName: string }
export interface DatasheetProduct { inventoryId: string; name: string; files: DatasheetFile[] }

const RANK: [RegExp, number][] = [[/panel|module|pv\b/i, 0], [/inverter/i, 1], [/batter|lithium|lifepo/i, 2], [/vfd|drive|pump/i, 3]];
export const datasheetRank = (label: string) => RANK.find(([re]) => re.test(label))?.[1] ?? 4;

export interface AttachedDatasheet { path: string; name: string; sourceUrl?: string }

/** Picks each product's sheets once (Inventory files plus files attached directly in the proposal), in Panels → Inverters → Batteries → VFD → others order. */
export function planDatasheets(
  items: { inventoryId?: string; description: string; brand?: string; datasheets?: AttachedDatasheet[] }[],
  inventory: { id: string; name: string; category?: string }[],
  files: DatasheetFile[],
): { products: DatasheetProduct[]; missing: string[] } {
  const inv = new Map(inventory.map((i) => [i.id, i]));
  const seenItems = new Set<string>();
  const seenPaths = new Set<string>();
  const products: (DatasheetProduct & { rank: number; order: number })[] = [];
  const missing: string[] = [];
  items.forEach((item, order) => {
    const direct = item.datasheets || [];
    if (!item.inventoryId && !direct.length) return;
    const key = item.inventoryId || `${item.brand || ""}|${item.description}`.toLowerCase();
    if (seenItems.has(key)) return;
    seenItems.add(key);
    const product = item.inventoryId ? inv.get(item.inventoryId) : undefined;
    const name = product?.name || [item.brand, item.description].filter(Boolean).join(" ").trim() || "Product";
    const own = [
      ...(item.inventoryId ? files.filter((f) => f.inventoryId === item.inventoryId) : []),
      ...direct.map((d) => ({ id: d.path, inventoryId: item.inventoryId || "", filePath: d.path, fileName: d.name })),
    ].filter((f) => !seenPaths.has(f.filePath) && seenPaths.add(f.filePath));
    if (!own.length) { missing.push(name); return; }
    products.push({ inventoryId: item.inventoryId || "", name, files: own, order, rank: datasheetRank(`${product?.category || ""} ${name}`) });
  });
  products.sort((a, b) => a.rank - b.rank || a.order - b.order);
  return { products: products.map(({ rank: _r, order: _o, ...p }) => p), missing };
}

export async function loadDatasheets(inventoryIds?: string[]): Promise<DatasheetFile[]> {
  let q = supabase.from("product_datasheets").select("id, inventory_id, file_path, file_name").order("created_at");
  if (inventoryIds) { if (!inventoryIds.length) return []; q = q.in("inventory_id", inventoryIds); }
  const { data, error } = await q;
  if (error) throw error;
  return (data || []).map((r) => ({ id: r.id, inventoryId: r.inventory_id, filePath: r.file_path, fileName: r.file_name }));
}

export async function datasheetUrl(path: string) {
  const { data } = await supabase.storage.from("product-datasheets").createSignedUrl(path, 900);
  return data?.signedUrl;
}
