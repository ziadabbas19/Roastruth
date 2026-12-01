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
/** The public profile: /u/{username}. Without a locale it opens in the visitor's language. */
export const profilePath = (username: string, locale?: string) =>
    (locale ? '/' + locale : '') + '/u/' + encodeURIComponent(username);
/** Whether profiles and public Q&A may offer this message link: a custom ending (name~ending) stays private. */
export const isOpenLink = (handle: string) => !handle.includes('~');
