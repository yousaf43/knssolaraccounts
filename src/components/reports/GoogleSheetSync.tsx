import { useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

const SHEET_URL = 'https://docs.google.com/spreadsheets/d/1KANVbJUAcJjPBM4n7PNbw-PPR07ZLx3SpTjPM0N5fcA/edit';
export function GoogleSheetSync() {
  const [busy, setBusy] = useState(false);
  async function sync() {
    if (busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke('report-sheets', { body: { action: 'sync' } });
      if (error) {
        const text = error instanceof FunctionsHttpError ? await error.context.text() : error.message;
        let message = text;
        try { const body = JSON.parse(text); message = body.details ? `${body.error}: ${body.details}` : body.error || text; } catch { /* plain error */ }
        throw new Error(message);
      }
      if (!data?.ok) throw new Error(data?.error || 'Could not update Google Sheet.');
      toast.success('Google Sheet updated', { description: 'Reports 037, 085 and stock list · ' + new Date(data.syncedAt).toLocaleString('en-GB') });
    } catch (error) {
      toast.error('Google Sheet not updated', { description: error instanceof Error ? error.message : 'Please try again.' });
    } finally { setBusy(false); }
  }
  return <>
    <Button variant="outline" size="sm" className="text-xs gap-1.5" disabled={busy} onClick={sync}>
      <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin motion-reduce:animate-none' : ''}`} />
      {busy ? 'Syncing…' : 'Sync Google Sheet'}
    </Button>
    <Button variant="ghost" size="icon" className="h-8 w-8" asChild>
      <a href={SHEET_URL} target="_blank" rel="noopener noreferrer" aria-label="Open Google Sheet" title="Open Google Sheet"><ExternalLink className="w-3.5 h-3.5" /></a>
    </Button>
  </>;
}