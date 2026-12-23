import { fuzzyMatch } from '../util.js';
import { partnerActive } from './shared.js';

export const serializeGovernorate = (g) => ({ id: g.id, nameEn: g.nameEn, nameAr: g.nameAr, lat: g.lat, lng: g.lng });
export const serializeCategory = (c) => ({ id: c.id, nameEn: c.nameEn, nameAr: c.nameAr });

/** Public partner shape: name, address and hours (needed to hand over medicine). No licence data. */
export const serializePartner = (p) => ({
  id: p.id,
  type: p.type,
  nameEn: p.nameEn,
  nameAr: p.nameAr,
  addressEn: p.addressEn,
  addressAr: p.addressAr,
  governorateId: p.governorateId,
  workingHours: p.workingHours,
});

export async function listGovernorates(ctx) {
  return (await ctx.repo.listGovernorates()).map(serializeGovernorate);
}

export async function listCategories(ctx) {
  return (await ctx.repo.listCategories()).map(serializeCategory);
}

export async function listPartners(ctx, { governorateId } = {}) {
  const now = ctx.clock.now();
  return (await ctx.repo.listPartners())
    .filter((p) => partnerActive(p, now) && (!governorateId || p.governorateId === governorateId))
    .map(serializePartner);
}

export async function searchCatalog(ctx, { q } = {}) {
  const items = await ctx.repo.listCatalog();
  const restricted = await ctx.repo.listRestrictedTerms();
  return items
    .filter((c) => c.active !== false && !c.restricted && !isRestricted(restricted, c))
    .filter((c) => !q || fuzzyMatch(q, [c.nameEn, c.nameAr, c.activeIngredient]))
    .map((c) => ({
      id: c.id,
      nameEn: c.nameEn,
      nameAr: c.nameAr,
      activeIngredient: c.activeIngredient,
      strength: c.strength,
      dosageForm: c.dosageForm,
      categoryId: c.categoryId ?? null,
      rxRequired: c.rxRequired,
    }));
}

const norm = (s) => String(s ?? '').toLowerCase();

/** FR-LST-04 / BR-02: substring match on name or active ingredient (English or Arabic). */
export function isRestricted(terms, fields) {
  const hay = [fields.nameEn, fields.nameAr, fields.activeIngredient].map(norm);
  return terms.some((t) => hay.some((h) => h.includes(norm(t))));
}
