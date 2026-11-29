import { supabase } from "@/integrations/supabase/client";

export interface DatasheetFile { id: string; inventoryId: string; filePath: string; fileName: string }
export interface DatasheetProduct { inventoryId: string; name: string; files: DatasheetFile[] }

const RANK: [RegExp, number][] = [[/panel|module|pv\b/i, 0], [/inverter/i, 1], [/batter|lithium|lifepo/i, 2], [/vfd|drive|pump/i, 3]];
export const datasheetRank = (label: string) => RANK.find(([re]) => re.test(label))?.[1] ?? 4;

/** Picks each linked product once, in Panels → Inverters → Batteries → VFD → others order. */
export function planDatasheets(
  items: { inventoryId?: string; description: string; brand?: string }[],
  inventory: { id: string; name: string; category?: string }[],
  files: DatasheetFile[],
): { products: DatasheetProduct[]; missing: string[] } {
  const inv = new Map(inventory.map((i) => [i.id, i]));
  const seen = new Set<string>();
  const products: (DatasheetProduct & { rank: number; order: number })[] = [];
  const missing: string[] = [];
  items.forEach((item, order) => {
    if (!item.inventoryId || seen.has(item.inventoryId)) return;
    seen.add(item.inventoryId);
    const product = inv.get(item.inventoryId);
    const name = product?.name || item.description;
    const own = files.filter((f) => f.inventoryId === item.inventoryId);
    if (!own.length) { missing.push(name); return; }
    products.push({ inventoryId: item.inventoryId, name, files: own, order, rank: datasheetRank(`${product?.category || ""} ${name}`) });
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
