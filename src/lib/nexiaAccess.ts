import { supabase } from '@/integrations/supabase/client';

export async function nexiaWriteEnabled(companyId: string): Promise<boolean> {
  const { data, error } = await supabase.from('nexia_settings' as never).select('write_enabled').eq('company_id', companyId).maybeSingle();
  if (error) throw new Error('Nexia write access could not be verified. Please try again.');
  return data ? (data as { write_enabled: boolean }).write_enabled === true : true;
}

/** Only the user's explicit answer can authorize the waiting change. */
export function isNexiaApproval(text: string): boolean {
  const answer = text.toLowerCase().replace(/[.!?,]/g, '').trim().replace(/\s+/g, ' ');
  return /^(yes|yes please|confirm|confirm delete|yes delete|yes save|haan|han|ha|ji haan|ji han|haan kar do|han kar do|kar do|kardo|save kar do|delete kar do|pakka|pakka delete kar do)$/.test(answer);
}