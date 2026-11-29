import {
    Infinity as InfinityIcon,
    Heart,
    Scale,
    Fingerprint,
    Shield,
    Users,
    Mountain,
    Landmark,
    MessagesSquare,
    Sprout
} from 'lucide-react';
const art = {
    existence: InfinityIcon,
    relationships: Heart,
    ethics: Scale,
    identity: Fingerprint,
    trust: Shield,
    friendship: Users,
    family: Sprout,
    ambition: Mountain,
    society: Landmark,
    communication: MessagesSquare
};
export const packOrder = [
    'existence',
    'relationships',
    'ethics',
    'identity',
    'trust',
    'family',
    'ambition',
    'society',
    'friendship',
    'communication'
];
export function PackIcon({ id, size = 20 }: { id: string; size?: number }) {
    const Icon = art[id as keyof typeof art] || MessagesSquare;
    return <Icon size={size} aria-hidden="true" />;
}
