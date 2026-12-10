import { describe, it, expect, vi, beforeEach } from 'vitest';
const { result } = vi.hoisted(() => ({ result: { value: { data: null as null | { write_enabled: boolean }, error: null as null | { message: string } } } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => result.value }) }) }) } }));
import { nexiaWriteEnabled, isNexiaApproval } from './nexiaAccess';

describe('Nexia access and explicit answers', () => {
  beforeEach(() => { result.value = { data: null, error: null }; });
  it('turning write access off blocks changes', async () => {
    result.value.data = { write_enabled: false };
    expect(await nexiaWriteEnabled('company')).toBe(false);
  });
  it('an unavailable access check fails closed', async () => {
    result.value.error = { message: 'unavailable' };
    await expect(nexiaWriteEnabled('company')).rejects.toThrow('could not be verified');
  });
  it('accepts a clear Roman Urdu yes but not unrelated or negative replies', () => {
    expect(isNexiaApproval('han kar do')).toBe(true);
    expect(isNexiaApproval('yes')).toBe(true);
    expect(isNexiaApproval('nahi delete mat karo')).toBe(false);
    expect(isNexiaApproval('stock dikhao')).toBe(false);
    expect(isNexiaApproval('yes but change the amount to 100')).toBe(false);
  });
});