import { useRef, useState } from "react";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { FileText, Globe, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { datasheetUrl, type AttachedDatasheet } from "@/lib/productDatasheets";
import type { ProposalItem } from "@/pages/Proposals";

/** Datasheets attached directly to one proposal line: upload a file or find the manufacturer PDF online. */
export function ProposalItemDatasheets({ item, onChange }: { item: ProposalItem; onChange: (sheets: AttachedDatasheet[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"" | "upload" | "web">("");
  const sheets = item.datasheets || [];

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy("upload");
    try {
      const { data: companyId } = await supabase.rpc("current_company_id");
      if (!companyId) throw new Error("No company found for your account");
      const added: AttachedDatasheet[] = [];
      for (const file of Array.from(list)) {
        if (file.size > 20 * 1024 * 1024) { toast.error(`${file.name} is larger than 20 MB`); continue; }
        const path = `${companyId}/proposal/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
        const { error } = await supabase.storage.from("product-datasheets").upload(path, file, { contentType: file.type });
        if (error) throw error;
        added.push({ path, name: file.name });
      }
      if (added.length) { onChange([...sheets, ...added]); toast.success("Datasheet added — click Save to keep it"); }
    } catch (e) {
      toast.error(`Upload failed: ${(e as Error).message}`);
    } finally { setBusy(""); if (input.current) input.current.value = ""; }
  };

  const findOnline = async () => {
    if (item.description.trim().length < 3) return toast.error("Write the product name first");
    setBusy("web");
    try {
      const { data, error } = await supabase.functions.invoke("datasheet-fetch", { body: { brand: item.brand || "", description: item.description, model: item.model || undefined } });
      if (error) {
        const body = error instanceof FunctionsHttpError ? await error.context.json().catch(() => ({})) : {};
        throw new Error(body.error || error.message);
      }
      onChange([...sheets, data.datasheet]);
      toast.success("Datasheet found — open it to check it is the right model, then Save");
    } catch (e) {
      toast.error((e as Error).message || "Datasheet search failed");
    } finally { setBusy(""); }
  };

  const view = async (s: AttachedDatasheet) => {
    const url = await datasheetUrl(s.path);
    if (url) window.open(url, "_blank", "noopener"); else toast.error("Could not open datasheet");
  };

  return (
    <div className="mt-1 space-y-1">
      {sheets.map((s) => (
        <div key={s.path} className="flex items-center gap-1 text-[11px] text-primary">
          <FileText className="h-3 w-3 shrink-0" />
          <button type="button" className="truncate underline" onClick={() => void view(s)} title={s.sourceUrl || s.name}>{s.name}</button>
          {s.sourceUrl && <span className="text-muted-foreground">(online)</span>}
          <button type="button" aria-label={`Remove ${s.name}`} className="text-muted-foreground hover:text-destructive" onClick={() => onChange(sheets.filter((x) => x.path !== s.path))}><X className="h-3 w-3" /></button>
        </div>
      ))}
      <div className="flex flex-wrap gap-1">
        <input ref={input} type="file" accept="application/pdf,image/*" multiple className="hidden" onChange={(e) => void upload(e.target.files)} />
        <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[11px]" disabled={!!busy} onClick={() => input.current?.click()}>
          {busy === "upload" ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Upload className="mr-1 h-3 w-3" />}Add datasheet
        </Button>
        <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[11px]" disabled={!!busy} onClick={() => void findOnline()}>
          {busy === "web" ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Globe className="mr-1 h-3 w-3" />}Find online
        </Button>
      </div>
    </div>
  );
}
