/** Older generated payment splits must not conflict with full advance payment. */
export function proposalPaymentMethod(value: string): string {
  const text = value.trim();
  if (!text || /^70% advance payment and 30% after delivery\.?$/i.test(text)) return "Bank / Cash";
  return text;
}