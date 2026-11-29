import type { Metadata } from 'next';

export function socialMetadata({
    title,
    description,
    url,
    image,
    article
}: {
    title: string;
    description: string;
    url: string;
    image: { url: string; width: number; height: number; alt: string };
    article?: string;
}): Metadata {
    return {
        title,
        description,
        openGraph: {
            ...(article ? { type: 'article' as const, publishedTime: article } : {}),
            title,
            description,
            url,
            images: [image]
        },
        twitter: {
            card: 'summary_large_image',
            title,
            description,
            images: [{ url: image.url, alt: image.alt }]
        }
    };
}
