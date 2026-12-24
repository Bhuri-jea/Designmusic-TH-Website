import { select } from './supabase.ts';
// Fixed pages (home, accessories) link to products by the address they first had. This finds where they live now.
export async function currentProductSlugs(): Promise<Map<string, string>> {
  try {
    const rows = await select<{ slug: string; original_slug: string }>('catalog_products', { select: 'slug,original_slug', original_slug: 'not.is.null' });
    return new Map(rows.map(row => [row.original_slug, row.slug]));
  } catch { return new Map(); }
}
