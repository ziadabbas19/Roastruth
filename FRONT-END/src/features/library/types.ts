export type Localized = { en?: string; ar?: string };
export const label = (value: Localized, locale: string) =>
    value[locale === 'ar' ? 'ar' : 'en'] || value.en || value.ar || '';
export interface Question {
    id: string;
    categoryId?: string;
    scenarioId?: string;
    category: Localized;
    question: Localized;
    options: { id: string; label: Localized; allowsFreeText: boolean }[];
}
export interface Category {
    id: string;
    name: Localized;
    count: number;
}
export interface Collection {
    id: string;
    name: string;
    questions: string[];
}
