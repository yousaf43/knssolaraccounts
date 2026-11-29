import { useEffect, useRef, useState } from "react";
import { FileText, Loader2, Upload, ExternalLink } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDeleteDialog } from "@/components/ConfirmDeleteDialog";
import { toast } from "sonner";
import { datasheetUrl, loadDatasheets, type DatasheetFile } from "@/lib/productDatasheets";

export function ProductDatasheetsDialog({ product, onClose }: { product: { id: string; name: string } | null; onClose: () => void }) {
  const [files, setFiles] = useState<DatasheetFile[]>([]);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const refresh = async (id: string) => { try { setFiles(await loadDatasheets([id])); } catch { toast.error("Could not load datasheets"); } };
  useEffect(() => { if (product) void refresh(product.id); else setFiles([]); }, [product]);

  const upload = async (list: FileList | null) => {
    if (!product || !list?.length) return;
    setBusy(true);
    try {
      const { data: companyId } = await supabase.rpc("current_company_id");
      if (!companyId) throw new Error("No company found for your account");
      for (const file of Array.from(list)) {
        if (file.size > 20 * 1024 * 1024) { toast.error(`${file.name} is larger than 20 MB`); continue; }
        const path = `${companyId}/${product.id}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
        const up = await supabase.storage.from("product-datasheets").upload(path, file, { contentType: file.type });
        if (up.error) throw up.error;
        const { error } = await supabase.from("product_datasheets").insert({ inventory_id: product.id, file_path: path, file_name: file.name });
        if (error) { await supabase.storage.from("product-datasheets").remove([path]); throw error; }
      }
      toast.success("Datasheet saved");
      await refresh(product.id);
    } catch (e) {
      toast.error(`Upload failed: ${(e as Error).message}`);
    } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };

  const remove = async (f: DatasheetFile) => {
    const { error } = await supabase.from("product_datasheets").delete().eq("id", f.id);
    if (error) return toast.error("Could not delete");
    await supabase.storage.from("product-datasheets").remove([f.filePath]);
    setFiles((x) => x.filter((y) => y.id !== f.id));
    toast.success("Datasheet removed");
  };

  const open = async (f: DatasheetFile) => {
    const w = window.open("", "_blank");
    const url = await datasheetUrl(f.filePath);
    if (url && w) w.location.href = url; else { w?.close(); toast.error("Could not open file"); }
  };

  return (
    <Dialog open={!!product} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Datasheets — {product?.name}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">These files print automatically in proposals that include this product.</p>
        <div className="space-y-2">
          {files.length === 0 && <p className="text-sm text-muted-foreground">No datasheet yet.</p>}
          {files.map((f) => (
            <div key={f.id} className="flex items-center gap-2 rounded-md border p-2">
              <FileText className="h-4 w-4 text-primary shrink-0" />
              <span className="flex-1 truncate text-sm">{f.fileName}</span>
              <Button size="sm" variant="ghost" onClick={() => open(f)} aria-label="Open"><ExternalLink className="h-4 w-4" /></Button>
              <ConfirmDeleteDialog onConfirm={() => remove(f)} title="Remove datasheet?" description={`Remove "${f.fileName}" from this product?`} />
            </div>
          ))}
        </div>
        <input ref={input} type="file" accept="application/pdf,image/*" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
        <Button onClick={() => input.current?.click()} disabled={busy}>
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}Upload datasheet (PDF or photo)
        </Button>
      </DialogContent>
    </Dialog>
  );
}
