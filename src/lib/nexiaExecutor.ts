import { supabase } from '@/integrations/supabase/client';
import { nexiaWriteEnabled } from './nexiaAccess';
import { canAccessMenu, type MenuRole } from './menuAccess';
import { planNexiaAction } from './nexiaActions';
import { NexiaActionGate } from './nexiaActionGate';

export async function runNexiaWriteTool(name: string, args: Record<string, unknown>, identity: { userId: string; companyId: string }, gate: NexiaActionGate) {
  if (name === 'cancel_action') return gate.cancel();
  if (!await nexiaWriteEnabled(identity.companyId)) { gate.cancel(); return { error: 'write_access_disabled' }; }
  const [{ data: member, error }, { data: menus, error: menuError }] = await Promise.all([
    supabase.from('user_roles').select('role').eq('user_id', identity.userId).single(),
    supabase.from('user_menu_access').select('menus').eq('user_id', identity.userId).maybeSingle(),
  ]);
  if (error || menuError || !member) { gate.cancel(); return { error: 'access_could_not_be_verified' }; }
  const allowed = (path: string) => canAccessMenu(path, member.role as MenuRole, menus?.menus ?? null);
  if (name === 'confirm_action') return gate.confirm();
  const plan = await planNexiaAction(name, args, { userId: identity.userId, allowed });
  if ('error' in plan) return plan;
  // Recheck access at execution time: an admin can turn it off while confirmation is waiting.
  return gate.propose({ ...plan, run: async () => {
    if (!await nexiaWriteEnabled(identity.companyId)) return { error: 'write_access_disabled' };
    const [{ data: role, error: roleError }, { data: access, error: accessError }] = await Promise.all([
      supabase.from('user_roles').select('role').eq('user_id', identity.userId).single(),
      supabase.from('user_menu_access').select('menus').eq('user_id', identity.userId).maybeSingle(),
    ]);
    if (roleError || accessError || !role) return { error: 'access_could_not_be_verified' };
    const paths: Record<string, string> = { add_customer: '/customers', update_customer: '/customers', add_supplier: '/purchases', add_expense: '/expenses', add_washing_record: '/solar-washing', update_item_price: '/inventory', adjust_stock: '/inventory', delete_record: args.type === 'customer' ? '/customers' : args.type === 'supplier' ? '/purchases' : '/expenses' };
    if (!canAccessMenu(paths[name], role.role as MenuRole, access?.menus ?? null)) return { error: 'access_not_allowed' };
    return plan.run();
  } });
}