// Offer categories: same values as the offer_category enum in the DB; labels are for forms and filters.
// Shared by the offer form (offers/), the public catalog (catalog/) and later reservations.
export const OFFER_CATEGORIES = {
  bakery: 'Випічка',
  ready_meal: 'Готові страви',
  dessert: 'Десерти',
  groceries: 'Продукти',
  drinks: 'Напої',
  other: 'Інше',
} as const;

export type OfferCategory = keyof typeof OFFER_CATEGORIES;

// Tuple form for z.enum()
export const OFFER_CATEGORY_VALUES = Object.keys(OFFER_CATEGORIES) as [
  OfferCategory,
  ...OfferCategory[],
];
