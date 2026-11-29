export const isPublicLink = (value: string) =>
    /^(?:[0-9a-f]{8}|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.test(value);

export const isPublicReplyId = (value: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);

/** Short Q&A slugs; original UUID links stay valid. */
export const isPublicReplyKey = (value: string) => isPublicReplyId(value) || /^[0-9a-f]{12}$/.test(value);
