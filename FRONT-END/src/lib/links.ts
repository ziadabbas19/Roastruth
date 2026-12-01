/** A link as people type it: no protocol. Copying and sharing still use the full URL. */
export const displayUrl = (url: string) => url.replace(/^https?:\/\//, '');

export const isPublicLink = (value: string) =>
    /^(?:[0-9a-f]{8}|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.test(value);

export const isPublicReplyId = (value: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);

/** Short Q&A slugs; original UUID links stay valid. */
export const isPublicReplyKey = (value: string) => isPublicReplyId(value) || /^[0-9a-f]{12}$/.test(value);

/** The message link: the plain username, or name~ending. */
export const messagePath = (handle: string) => '/' + encodeURIComponent(handle);
/** The public profile, by its permanent id. Without a locale it opens in the visitor's language. */
export const profilePath = (linkId: string, locale?: string) =>
    (locale ? '/' + locale : '') + '/profile/' + encodeURIComponent(linkId);
/**
 * Whether profiles and public Q&A may offer this message link. A custom ending (name~ending) stays
 * private; the plain link and random endings from before custom links existed stay public.
 */
export const isOpenLink = (handle: string) => !handle.includes('~') || /~[0-9a-f]{8}$/.test(handle);
