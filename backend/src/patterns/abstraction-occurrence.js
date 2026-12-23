/**
 * GoF / Domain Structural Pattern: Abstraction-Occurrence
 * Separates shared medicine identity (MedicineCatalog = Abstraction) from each
 * donated physical pack (MedicineListingOccurrence = Occurrence), eliminating
 * duplication and ensuring catalog-level restriction / Rx rules propagate cleanly.
 */
export class MedicineCatalog {
  constructor(record) {
    this.id = record.id;
    this.nameEn = record.nameEn;
    this.nameAr = record.nameAr;
    this.activeIngredient = record.activeIngredient;
    this.strength = record.strength;
    this.dosageForm = record.dosageForm;
    this.categoryId = record.categoryId ?? null;
    this.category = record.category ?? null;
    this.rxRequired = !!record.rxRequired;
    this.restricted = !!record.restricted;
    this.restrictionReason = record.restrictionReason ?? null;
    this.active = record.active !== false;
  }

  matchesRestrictedTerms(terms, isRestrictedFn) {
    return this.restricted || isRestrictedFn(terms, this);
  }
}

export class MedicineListingOccurrence {
  constructor(listingRecord, catalogItem = null) {
    this.listing = listingRecord;
    this.catalog = catalogItem ? new MedicineCatalog(catalogItem) : null;
  }

  get sharedIdentity() {
    if (this.catalog) {
      return {
        catalogId: this.catalog.id,
        nameEn: this.catalog.nameEn,
        nameAr: this.catalog.nameAr,
        activeIngredient: this.catalog.activeIngredient,
        strength: this.catalog.strength,
        dosageForm: this.catalog.dosageForm,
        rxRequired: this.catalog.rxRequired,
        restricted: this.catalog.restricted,
      };
    }
    return {
      catalogId: null,
      nameEn: this.listing.nameEn,
      nameAr: this.listing.nameAr,
      activeIngredient: this.listing.activeIngredient,
      strength: this.listing.strength,
      dosageForm: this.listing.dosageForm,
      rxRequired: !!this.listing.rxRequired,
      restricted: false,
    };
  }

  isRestricted(terms, isRestrictedFn) {
    if (this.catalog?.matchesRestrictedTerms(terms, isRestrictedFn)) return true;
    return isRestrictedFn(terms, this.listing);
  }
}
