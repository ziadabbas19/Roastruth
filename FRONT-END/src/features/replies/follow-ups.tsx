import type { FollowUp, PublicAuthor } from '@/lib/api';
import { PublicAnswerCard } from './public-answer';

const visible = 3;

/** Published follow-ups of a thread; long threads keep the rest behind a native disclosure. */
export function FollowUps({
    items,
    profile,
    title,
    more
}: {
    items: FollowUp[];
    profile: PublicAuthor;
    title: string;
    more: string;
}) {
    const card = ({ originalAsker, ...answer }: FollowUp) => (
        <PublicAnswerCard
            key={answer.slug}
            answer={answer}
            profile={profile}
            asker={originalAsker ? 'original' : 'anonymous'}
        />
    );
    return (
        <section className="thread" aria-labelledby="thread-title">
            <h2 id="thread-title">
                {title} <span className="thread-count">{items.length}</span>
            </h2>
            {items.slice(0, visible).map(card)}
            {items.length > visible && (
                <details className="thread-more">
                    <summary>{more.replace('{count}', String(items.length - visible))}</summary>
                    {items.slice(visible).map(card)}
                </details>
            )}
        </section>
    );
}
