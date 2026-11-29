import { label } from '@/features/library/types';
import type { PublicAnswer, PublicAuthor } from '@/lib/api';

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Shortens text to `max` graphemes, preferring a word boundary, without splitting emoji. */
export function clip(text: string, max: number) {
    const clean = text.replace(/\s+/gu, ' ').trim();
    const parts = Array.from(graphemes.segment(clean), (part) => part.segment);
    if (parts.length <= max) return clean;
    const head = parts.slice(0, max - 1).join('');
    const space = head.lastIndexOf(' ');
    return (space > head.length * 0.6 ? head.slice(0, space) : head).replace(/[\s.,،:;!?؟-]+$/u, '') + '…';
}

export const qaQuestion = (answer: Pick<PublicAnswer, 'question' | 'promptQuestion'>, locale: string) =>
    answer.promptQuestion ? label(answer.promptQuestion, locale) : answer.question;

export const authorName = (profile: Pick<PublicAuthor, 'displayName' | 'username'>) =>
    profile.displayName || '@' + profile.username;

export const qaRoute = (slug: string) => '/r/' + slug;

export const qaPath = (locale: string, slug: string) => `/${locale}${qaRoute(slug)}`;

export const qaImagePath = (locale: string, slug: string, format?: 'story') =>
    qaPath(locale, slug) + '/image' + (format ? '?format=' + format : '');
