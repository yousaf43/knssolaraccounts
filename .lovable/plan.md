# Proposal Datasheets (Panels, Inverters, Batteries, VFD)

## What you will get
- **Har product aur har company ki alag datasheet**: datasheet inventory ke har item (brand + model) ke saath save hogi. Jaise "Longi 585W" ki alag, "JA 605W" ki alag, "Growatt 10kW" ki alag. Proposal mein jo product select hoga, sirf usi ki datasheet lagegi.
- Ek product ki ek se zyada files bhi rakh saken (jaise datasheet + warranty sheet), aur purani file replace kar saken.
- **Inventory > product**: a new "Datasheet" upload (PDF or photo) for each product. Upload once, reuse in every proposal.
- **Proposal form**: each item line shows a "Datasheet attached" badge when its product has one. A checkbox per proposal: "Attach datasheets" (on by default).
- **Proposal PDF/print**: after the quotation, a "Technical Datasheets" section is added. Every PDF datasheet page prints as its own A4 page with a small heading (category + product name). Order: Solar Panels, Inverters, Batteries, VFD, others.
- Same product used twice prints only once. Products without a datasheet are skipped (listed in a small note so you know which are missing).
- Datasheets linked to the product itself, so changing a product in a proposal also changes its datasheet — never a wrong product's sheet.

## Technical details
- New private storage bucket `product-datasheets` (company-scoped folder paths, RLS on storage.objects for company members; admins/inventory-access upload/delete).
- Inventory product data gets `datasheet_path`, `datasheet_name` (nullable columns, additive migration with grants unchanged).
- Proposal option `attachDatasheets` stored in existing proposal data JSON via proposalOptions helpers.
- Print reuses `src/lib/attachmentPages.ts` (pdf.js page rendering) already used for warranty attachments; signed URLs fetched at print time; print window opens synchronously to avoid popup blocking.
- Same migration + bucket applied to the Hostinger backend too; Hostinger frontend redeploy needed.
- Small tests for dedupe/order and missing-datasheet listing.
