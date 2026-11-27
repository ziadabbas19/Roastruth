import Link from 'next/link';
import { brandLogo, navbarBrandLogo } from '@/lib/brand-assets';

export function Brand({
    href,
    label,
    variant = 'stacked'
}: {
    href: string;
    label: string;
    variant?: 'stacked' | 'navbar';
}) {
    const logo = variant === 'navbar' ? navbarBrandLogo : brandLogo;
    return (
        <Link
            className={variant === 'navbar' ? 'brand brand--navbar' : 'brand'}
            href={href}
            aria-label={label}
        >
            {(['light', 'dark'] as const).map((theme) => (
                // The local SVG already scales to the reserved dimensions without image optimization.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    key={theme}
                    className={`brand-logo brand-logo-${theme}`}
                    src={logo[theme]}
                    width={logo.width}
                    height={logo.height}
                    alt=""
                />
            ))}
        </Link>
    );
}
