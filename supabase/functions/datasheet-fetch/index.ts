import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";
import { aiIdentity } from "../_shared/ai-credentials.ts";
import { readyAIProviders } from "../_shared/ai-credentials.ts";
import { withGeminiModel } from "../_shared/gemini-models.ts";

// Finds a manufacturer datasheet PDF with Gemini + Google Search, downloads it server-side and saves it in the caller's company folder.
const Input = z.object({ brand: z.string().max(200).default(""), description: z.string().min(3).max(500), model: z.string().max(200).optional() });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const MAX = 20 * 1024 * 1024;

function safeUrl(raw: string) {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return null;
    const h = u.hostname;
    if (/^(localhost|.*\.local|.*\.internal)$/i.test(h) || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(":")) return null;
    return u;
  } catch { return null; }
}

async function download(raw: string) {
  let url = safeUrl(raw);
  for (let hop = 0; url && hop < 5; hop++) {
    const res = await fetch(url, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 (datasheet fetch)", Accept: "application/pdf,*/*" }, signal: AbortSignal.timeout(20000) });
    if (res.status >= 300 && res.status < 400) { await res.body?.cancel(); const next = res.headers.get("location"); url = next ? safeUrl(new URL(next, url).toString()) : null; continue; }
    if (!res.ok) { await res.body?.cancel(); return null; }
    if (Number(res.headers.get("content-length") || 0) > MAX) { await res.body?.cancel(); return null; }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX || bytes.length < 1000) return null;
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") return null;
    return { bytes, finalUrl: url.toString() };
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const { companyId } = await aiIdentity(req);
    const parsed = Input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Enter the product name, brand and model first" }, 400);
    const item = parsed.data;
    const gemini = (await readyAIProviders(companyId)).find((p) => p.provider === "gemini");
    if (!gemini) return json({ error: "Internet datasheet search needs a working Gemini key in Settings → AI Settings" }, 503);
    const name = [item.brand, item.model, item.description].filter(Boolean).join(" ");
    const prompt = `Find the official manufacturer datasheet PDF for this EXACT solar product: "${name}". Use Google Search. Return ONLY JSON: {"urls": ["https://...pdf", ...]} with up to 5 direct PDF links, best first, preferring the manufacturer's own website. Never return a datasheet of a different model or wattage. If none found return {"urls": []}.`;
    const res = await withGeminiModel((model) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: "POST", headers: { "x-goog-api-key": gemini.key, "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0 } }) }));
    if (!res.ok) {
      const status = res.status;
      await res.body?.cancel();
      return json({ error: status === 429 ? "Gemini quota finished; try later or update AI Settings" : status === 400 || status === 401 || status === 403 ? "Gemini key was rejected; update AI Settings" : `Internet search failed (${status})` }, 502);
    }
    const body = await res.json();
    const text: string = body.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "";
    const urls = new Set<string>();
    for (const m of text.matchAll(/https:\/\/[^\s"'<>)\]]+/g)) urls.add(m[0].replace(/[.,]+$/, ""));
    for (const c of body.candidates?.[0]?.groundingMetadata?.groundingChunks || []) if (c.web?.uri) urls.add(c.web.uri);
    for (const candidate of [...urls].slice(0, 10)) {
      const file = await download(candidate).catch(() => null);
      if (!file) continue;
      const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!;
      const client = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
      const fileName = `${name.replace(/[^\w.-]+/g, "_").slice(0, 80) || "datasheet"}.pdf`;
      const path = `${companyId}/proposal/${crypto.randomUUID()}-${fileName}`;
      const up = await client.storage.from("product-datasheets").upload(path, file.bytes, { contentType: "application/pdf" });
      if (up.error) return json({ error: `Could not save datasheet: ${up.error.message}` }, 500);
      return json({ datasheet: { path, name: fileName, sourceUrl: file.finalUrl } });
    }
    return json({ error: "No downloadable datasheet PDF was found online for this exact product. Please upload it yourself." }, 404);
  } catch (e) {
    const err = e as { status?: number; message?: string };
    return json({ error: err.message || "Datasheet search failed" }, err.status || 500);
  }
});
