import Link from 'next/link';

export function Mark() {
    return (
        <svg className="brand-mark" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="currentColor" d="M3 5h42v28H23L9 44V33H3zm7 7v14h6v4l6-4h16V12z" />
            <path fill="currentColor" d="M17 16h6v6h-6zm9 0h6v6h-6z" />
        </svg>
    );
}

export function Brand({ href, label }: { href: string; label: string }) {
    return (
        <Link className="brand" href={href} aria-label={label}>
            <Mark />
            <span dir="ltr">
                roast<span>ruth</span>
            </span>
        </Link>
    );
}
