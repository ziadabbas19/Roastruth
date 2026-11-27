import { MessageSquareMore } from 'lucide-react';

export function AnonymousAvatar() {
    return (
        <span className="anonymous-avatar" aria-hidden="true">
            <MessageSquareMore size={19} />
        </span>
    );
}
