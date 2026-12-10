import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { nexiaWriteEnabled } from '@/lib/nexiaAccess';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

export function NexiaAccessSettings() {
  const { company, role } = useAuth();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!company?.id) return;
    let active = true;
    nexiaWriteEnabled(company.id).then(value => { if (active) setEnabled(value); })
      .catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [company?.id]);
  async function update(value: boolean) {
    if (!company?.id || role !== 'admin') return;
    setBusy(true); setError('');
    const { error: failure } = await supabase.from('nexia_settings' as never).upsert({ company_id: company.id, write_enabled: value, updated_at: new Date().toISOString() } as never, { onConflict: 'company_id' });
    setBusy(false);
    if (failure) { setError(failure.message); return; }
    setEnabled(value);
    window.dispatchEvent(new CustomEvent('cb-nexia-access-changed'));
    toast.success(value ? 'Nexia write access enabled' : 'Nexia is now read-only');
  }
  return <section className="border-b border-border py-5 space-y-3" aria-label="Nexia access">
    <div className="flex items-center justify-between gap-4">
      <div className="flex items-center gap-2 flex-wrap"><Label htmlFor="nexia-write">Nexia write access</Label><Badge variant="secondary">{enabled ? 'Enabled' : 'Read-only'}</Badge></div>
      <Switch id="nexia-write" aria-label="Nexia write access" checked={enabled} disabled={busy || !!error || !company || role !== 'admin'} onCheckedChange={value => void update(value)} />
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </section>;
}