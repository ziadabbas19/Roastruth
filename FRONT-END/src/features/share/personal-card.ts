import type { Question } from '@/features/library/types';
import { initialDesign } from '@/features/studio/card';
import { cardStyles, type CardStyle } from '@/features/studio/styles';

export type PersonalDesign = { layout: CardStyle; avatar: boolean; username: boolean };
export const defaultPersonalDesign: PersonalDesign = { layout: 'signature', avatar: false, username: true };

export const anonymousCard: Question = {
    id: 'anonymous',
    category: { en: 'Anonymous messages', ar: 'رسايل من غير اسم' },
    question: { en: 'Send me an anonymous message.', ar: 'ابعتلي رسالة من غير اسم.' },
    options: []
};

export function personalCardDesign(design: PersonalDesign) {
    const { color, align, font } = cardStyles[design.layout];
    return { ...initialDesign, ...design, color, align, font };
}
