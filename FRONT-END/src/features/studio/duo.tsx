'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import { useSearchParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Share2, UserRound, Users } from 'lucide-react';
import { toast } from 'sonner';
import { productApi, publicApi } from '@/lib/api';
import { useLive } from '@/lib/live';
import { usePublicOrigin } from '@/components/providers';
import { label, type Question, type Category, type Collection } from '@/features/library/types';
import { PackIcon, packOrder } from '@/features/library/pack-art';
import { AnswerForm, type Answer } from './answer';
import { Failure, Loading } from '@/components/feedback';
type Session = {
    id: string;
    expiresAt: string;
    status: 'waiting' | 'active' | 'ended' | 'complete' | 'expired';
    seat: number;
    rounds: number;
    round: number;
    question?: Question;
    submitted?: number[];
    discussion?: { seat: number; text: string }[];
    reveal?: { seat: number; answer: Answer }[];
};
export function DuoBuilder() {
    const locale = useLocale(),
        ar = locale === 'ar',
        args = useSearchParams();
    const [session, setSession] = useState(''),
        [invite, setInvite] = useState(''),
        [rounds, setRounds] = useState(5),
        [categories, setCategories] = useState<string[]>([]),
        [collection, setCollection] = useState(''),
        [curated, setCurated] = useState<string[]>(args.get('question') ? [args.get('question')!] : []),
        [search, setSearch] = useState('');
    const cat = useQuery({
        queryKey: ['categories'],
        queryFn: async () =>
            (await publicApi.get<{ categories: Category[] }>('/library/categories')).data.categories
    });
    const packs = useQuery({
        queryKey: ['private', 'collections'],
        queryFn: async () => (await productApi.get<Collection[]>('/library/collections')).data
    });
    const qs = useQuery({
        queryKey: ['duo-picker', search],
        enabled: !!search,
        queryFn: async () =>
            (await publicApi.get<{ questions: Question[] }>('/library/questions', { params: { search } }))
                .data.questions
    });
    const sessions = useQuery({
        queryKey: ['private', 'duos'],
        queryFn: async () => (await productApi.get<Session[]>('/duo')).data
    });
    const create = useMutation({
        mutationFn: async () =>
            (
                await productApi.post<{ id: string; invite: string }>('/duo', {
                    rounds,
                    categories,
                    collection: collection || undefined,
                    questions: curated
                })
            ).data,
        onSuccess: (r) => {
            setSession(r.id);
            setInvite(r.invite);
            history.replaceState(null, '', '?session=' + r.id);
            void sessions.refetch();
        }
    });
    const id = args.get('session') || session;
    if (id) return <DuoRoom id={id} invitation={invite} />;
    return (
        <div className="app-flow duo-builder">
            <header className="page-heading">
                <Users size={28} />
                <h1>{ar ? 'دويتو' : 'Roastruth Duo'}</h1>
                <p>
                    {ar
                        ? 'بينك وبين شخص واحد. كل واحد يجاوب لوحده، وبعدين تشوفوا الإجابتين سوا.'
                        : 'A private conversation for two. Answer independently, then reveal your answers together.'}
                </p>
            </header>
            <section className="duo-setup form-stack">
                <h2>{ar ? 'ابدأ جلسة' : 'Create a session'}</h2>
                <div className="library-controls">
                    <fieldset className="duo-round-picker">
                        <legend>{ar ? 'الجولات' : 'Rounds'}</legend>
                        <div>
                            {[5, 10, 20, 50].map((n) => (
                                <button
                                    type="button"
                                    key={n}
                                    aria-pressed={rounds === n}
                                    onClick={() => setRounds(n)}
                                >
                                    {n}
                                </button>
                            ))}
                        </div>
                    </fieldset>
                    <label>
                        {ar ? 'مجموعة محفوظة' : 'Saved collection'}
                        <select value={collection} onChange={(e) => setCollection(e.target.value)}>
                            <option value="">{ar ? 'المكتبة كلها' : 'Entire library'}</option>
                            {packs.data?.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.name}
                                </option>
                            ))}
                        </select>
                    </label>
                </div>
                <fieldset>
                    <legend>{ar ? 'اختار المجموعات' : 'Choose categories'}</legend>
                    {cat.isPending && <Loading />}
                    {cat.isSuccess && !cat.data.length && (
                        <p>{ar ? 'مفيش مجموعات متاحة دلوقتي.' : 'There are no packs available right now.'}</p>
                    )}
                    <div className="duo-pack-picker">
                        {cat.data &&
                            packOrder
                                .flatMap((id) => cat.data.filter((c) => c.id === id))
                                .map((c) => (
                                    <button
                                        key={c.id}
                                        type="button"
                                        className={'pack pack-' + c.id}
                                        aria-pressed={categories.includes(c.id)}
                                        onClick={() =>
                                            setCategories(
                                                categories.includes(c.id)
                                                    ? categories.filter((i) => i !== c.id)
                                                    : [...categories, c.id]
                                            )
                                        }
                                    >
                                        <PackIcon id={c.id} />
                                        <strong>{label(c.name, locale)}</strong>
                                    </button>
                                ))}
                    </div>
                </fieldset>
                <details>
                    <summary>{ar ? 'اختار أسئلة بنفسك' : 'Choose specific questions'}</summary>
                    <label>
                        {ar ? 'دور على سؤال' : 'Find a question'}
                        <input
                            type="search"
                            maxLength={120}
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </label>
                    {qs.data?.map((q) => (
                        <label key={q.id}>
                            <input
                                type="checkbox"
                                checked={curated.includes(q.id)}
                                onChange={() =>
                                    setCurated(
                                        curated.includes(q.id)
                                            ? curated.filter((id) => id !== q.id)
                                            : [...curated, q.id]
                                    )
                                }
                            />
                            {label(q.question, locale)}
                        </label>
                    ))}
                    {curated.length > 0 && (
                        <p>
                            {curated.length} {ar ? 'أسئلة مختارة' : 'selected'}
                        </p>
                    )}
                </details>
                <div className="duo-setup-summary">
                    <span>
                        <Users size={17} />
                        {ar ? 'شخصين' : 'Two players'}
                    </span>
                    <span>{ar ? `${rounds} جولات` : `${rounds} rounds`}</span>
                    <span>
                        {curated.length
                            ? ar
                                ? 'اختياراتك مع الباقي عشوائي'
                                : 'Curated picks + random fill'
                            : ar
                              ? 'أسئلة عشوائية'
                              : 'Random questions'}
                    </span>
                </div>
                <button
                    className="button primary"
                    disabled={create.isPending || cat.isPending || curated.length > rounds}
                    onClick={() => create.mutate()}
                >
                    {ar ? 'ابدأ جلسة' : 'Create session'}
                </button>
                {[cat, packs, create, qs].map((q, i) =>
                    q.isError ? <Failure key={i} error={q.error} /> : null
                )}
            </section>
            <h2>{ar ? 'جلساتك' : 'Your sessions'}</h2>
            {sessions.data?.length ? (
                sessions.data.map((s) => (
                    <Link
                        className="question-entry"
                        key={s.id}
                        href={'/' + locale + '/app/duo?session=' + s.id}
                    >
                        {statusLabel(s.status, ar)} · {s.round}/{s.rounds}
                    </Link>
                ))
            ) : (
                <p>{ar ? 'لسه مفيش جلسات.' : 'No sessions yet.'}</p>
            )}
        </div>
    );
}
function statusLabel(status: Session['status'], ar: boolean) {
    return {
        waiting: ar ? 'في انتظار صاحبك' : 'Waiting for your partner',
        active: ar ? 'جلسة شغالة' : 'In progress',
        ended: ar ? 'الجلسة اتقفلت' : 'Session ended',
        complete: ar ? 'خلّصتوا الجولات' : 'Session complete',
        expired: ar ? 'انتهت الصلاحية' : 'Session expired'
    }[status];
}
export function DuoRoom({
    id,
    invitation = '',
    guest = false
}: {
    id: string;
    invitation?: string;
    guest?: boolean;
}) {
    const locale = useLocale(),
        ar = locale === 'ar',
        client = useQueryClient(),
        origin = usePublicOrigin();
    const [invite, setInvite] = useState(invitation);
    const [comment, setComment] = useState('');
    const http = guest ? publicApi : productApi;
    const state = useQuery({
        queryKey: ['private', 'duo', id],
        queryFn: async () => (await http.get<Session>('/duo/' + id)).data
    });
    const live = useLive({ session: id, enabled: state.isSuccess, guest });
    async function act(action: string, answer?: Answer) {
        try {
            const { data } = await http.post('/duo/' + id, {
                action,
                round: state.data?.round,
                comment: action === 'discuss' ? comment : undefined,
                answer
            });
            if (data.invite) setInvite(data.invite);
            if (action === 'discuss') setComment('');
        } finally {
            await client.invalidateQueries({ queryKey: ['private', 'duo', id] });
        }
    }
    useEffect(() => {
        if (!state.data || !['active', 'waiting'].includes(state.data.status)) return;
        const timer = setTimeout(
            () => void client.invalidateQueries({ queryKey: ['private', 'duo', id] }),
            Math.max(100, new Date(state.data.expiresAt).getTime() - Date.now() + 100)
        );
        return () => clearTimeout(timer);
    }, [state.data, id, client]);
    const transition = useMutation({ mutationFn: (action: string) => act(action) });
    if (state.isPending) return <Loading block />;
    if (state.isError) return <Failure error={state.error} retry={() => state.refetch()} />;
    const s = state.data,
        other = s.seat === 1 ? 2 : 1,
        q = s.question,
        url = origin + '/duo/' + invite;
    return (
        <div className="duo-room question-reader" data-state={s.status}>
            <div className={'duo-scene pack-' + (q?.categoryId || 'communication')} aria-hidden="true" />
            <div className="duo-room-content">
                <header className="page-heading">
                    <small>Roastruth Duo</small>
                    <h1>{statusLabel(s.status, ar)}</h1>
                    {['active', 'waiting'].includes(s.status) && (
                        <p role="status">
                            {live.connected
                                ? live.seats.includes(other)
                                    ? ar
                                        ? 'الطرف التاني متصل'
                                        : 'Partner online'
                                    : ar
                                      ? 'مستنيين اتصال الطرف التاني'
                                      : 'Partner offline'
                                : ar
                                  ? 'بنعيد الاتصال…'
                                  : 'Reconnecting…'}
                        </p>
                    )}
                </header>
                {['active', 'waiting'].includes(s.status) && (
                    <div className="duo-players">
                        {[s.seat, other].map((seat) => (
                            <div className="duo-player" key={seat}>
                                <span className="duo-avatar" data-online={live.seats.includes(seat)}>
                                    <UserRound size={22} />
                                </span>
                                <strong>
                                    {seat === s.seat ? (ar ? 'إنت' : 'You') : ar ? 'الطرف التاني' : 'Partner'}
                                </strong>
                                <small>
                                    {s.submitted?.includes(seat)
                                        ? ar
                                            ? 'جاوب'
                                            : 'Answered'
                                        : live.seats.includes(seat)
                                          ? ar
                                              ? 'متصل'
                                              : 'Online'
                                          : ar
                                            ? 'مش متصل'
                                            : 'Offline'}
                                </small>
                            </div>
                        ))}
                    </div>
                )}
                {s.status === 'complete' && (
                    <section className="duo-complete">
                        <span>
                            <Check size={33} />
                        </span>
                        <h2>{ar ? 'وصلتوا لآخر جولة' : 'You reached the last round'}</h2>
                        <p>
                            {ar
                                ? `خلصتوا جلسة من ${s.rounds} جولات مع بعض.`
                                : `Your ${s.rounds}-round session is complete.`}
                        </p>
                    </section>
                )}
                {s.status === 'waiting' && s.seat === 1 && (
                    <div className="form-stack">
                        <p>
                            {ar
                                ? 'الدعوة لشخص واحد وصالحة لمدة يوم.'
                                : 'Invite one person. The private invitation expires after 24 hours.'}
                        </p>
                        {invite ? (
                            <>
                                <input
                                    readOnly
                                    aria-label={ar ? 'لينك الدعوة' : 'Invitation link'}
                                    value={url}
                                />
                                <div className="button-row">
                                    <button
                                        className="button secondary"
                                        onClick={async () => {
                                            try {
                                                await navigator.clipboard.writeText(url);
                                                toast.success(ar ? 'اتنسخ' : 'Copied');
                                            } catch {
                                                toast.error(
                                                    ar
                                                        ? 'انسخ اللينك يدوي'
                                                        : 'Select and copy the invitation link'
                                                );
                                            }
                                        }}
                                    >
                                        <Copy size={16} />
                                        {ar ? 'انسخ الدعوة' : 'Copy invitation'}
                                    </button>
                                    {typeof navigator !== 'undefined' && Boolean(navigator.share) && (
                                        <button
                                            className="button secondary"
                                            onClick={() =>
                                                void navigator.share({ url }).catch(() => undefined)
                                            }
                                        >
                                            <Share2 size={16} />
                                            {ar ? 'شارك الدعوة' : 'Share invitation'}
                                        </button>
                                    )}
                                </div>
                            </>
                        ) : null}
                        <button
                            className="button secondary"
                            disabled={transition.isPending}
                            onClick={() => transition.mutate('invite')}
                        >
                            {ar ? 'دعوة جديدة' : 'Generate new invitation'}
                        </button>
                    </div>
                )}
                {s.status === 'active' && q && (
                    <>
                        <progress
                            aria-label={ar ? 'تقدّم الجلسة' : 'Round progress'}
                            value={s.round}
                            max={s.rounds}
                        />
                        <small className="duo-round">
                            <PackIcon id={q.categoryId || ''} size={16} />
                            {ar ? 'جولة' : 'Round'} {s.round} / {s.rounds} · {label(q.category, locale)}
                        </small>
                        {s.reveal ? (
                            <section className="duo-reveal">
                                <h2>{ar ? 'إجاباتكم' : 'Both answers'}</h2>
                                <p>{label(q.question, locale)}</p>
                                <div className="duo-answer-pair">
                                    {s.reveal.map((r) => (
                                        <div className="revealed" key={r.seat}>
                                            <b>
                                                {r.seat === s.seat
                                                    ? ar
                                                        ? 'إنت'
                                                        : 'You'
                                                    : ar
                                                      ? 'الطرف التاني'
                                                      : 'Partner'}
                                            </b>
                                            <p dir="auto">
                                                {r.answer.text ||
                                                    label(
                                                        q.options.find((o) => o.id === r.answer.optionId)!
                                                            .label,
                                                        locale
                                                    )}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                                {s.reveal.every((r) => r.answer.optionId && !r.answer.text) && (
                                    <p className="fine-print">
                                        {s.reveal[0].answer.optionId === s.reveal[1].answer.optionId
                                            ? ar
                                                ? 'اخترتوا نفس الاختيار.'
                                                : 'You picked the same option.'
                                            : ar
                                              ? 'اخترتوا اختيارين مختلفين.'
                                              : 'You picked different options.'}
                                    </p>
                                )}
                                <div className="form-stack duo-discussion">
                                    <h3>{ar ? 'الكلام بينكم' : 'Round discussion'}</h3>
                                    {s.discussion?.map((note, i) => (
                                        <p dir="auto" data-own={note.seat === s.seat} key={i}>
                                            <strong>
                                                {note.seat === s.seat
                                                    ? ar
                                                        ? 'إنت'
                                                        : 'You'
                                                    : ar
                                                      ? 'الطرف التاني'
                                                      : 'Partner'}
                                            </strong>{' '}
                                            · {note.text}
                                        </p>
                                    ))}
                                    <label>
                                        {ar ? 'تعليق خاص' : 'Private comment'}
                                        <input
                                            value={comment}
                                            maxLength={500}
                                            onChange={(e) => setComment(e.target.value)}
                                        />
                                    </label>
                                    <button
                                        className="button secondary"
                                        disabled={transition.isPending || !comment.trim()}
                                        onClick={() => transition.mutate('discuss')}
                                    >
                                        {ar ? 'ابعت تعليق' : 'Send comment'}
                                    </button>
                                </div>
                                <button
                                    className="button primary"
                                    disabled={transition.isPending}
                                    onClick={() => transition.mutate('next')}
                                >
                                    {ar ? 'الجولة الجاية' : 'Next round'}
                                </button>
                            </section>
                        ) : s.submitted?.includes(s.seat) ? (
                            <p role="status">
                                {ar
                                    ? 'إجابتك محفوظة. مستنيين الطرف التاني.'
                                    : 'Answer saved. Waiting for your partner.'}
                            </p>
                        ) : (
                            <AnswerForm
                                key={id + s.round}
                                draftKey={'roastruth-duo:' + id + ':' + s.seat + ':' + s.round}
                                q={q}
                                submit={(a) => act('answer', a)}
                            />
                        )}
                        {!s.reveal && (
                            <>
                                <p>
                                    {s.submitted?.includes(other)
                                        ? ar
                                            ? 'الطرف التاني جاوب.'
                                            : 'Your partner has answered.'
                                        : ar
                                          ? 'الإجابات هتظهر لما الاتنين يجاوبوا.'
                                          : 'Answers appear when both players have submitted.'}
                                </p>
                                <button
                                    className="button secondary"
                                    disabled={transition.isPending}
                                    onClick={() => transition.mutate('skip')}
                                >
                                    {ar
                                        ? 'تخطّي للاتنين ومسح إجابات الجولة'
                                        : 'Skip for both and discard this round’s answers'}
                                </button>
                            </>
                        )}
                    </>
                )}
                {['active', 'waiting'].includes(s.status) && (
                    <button
                        className="quiet-button"
                        disabled={transition.isPending}
                        onClick={() => transition.mutate('end')}
                    >
                        {ar ? 'إنهاء الجلسة' : 'End session'}
                    </button>
                )}
                {transition.isError && <Failure error={transition.error} />}
                {!guest && (
                    <a className="text-link" href={'/' + locale + '/app/duo'}>
                        {ar ? 'كل الجلسات' : 'All sessions'}
                    </a>
                )}
            </div>
        </div>
    );
}
export function Invitation({ token }: { token: string }) {
    const locale = useLocale(),
        ar = locale === 'ar',
        router = useRouter();
    const join = useMutation({
        mutationFn: async (asGuest: boolean) =>
            (
                await (asGuest ? publicApi : productApi).post<{
                    id: string;
                    participantType: 'account' | 'guest';
                }>('/duo/join', {
                    invite: token,
                    asGuest
                })
            ).data,
        onSuccess: (r) =>
            router.replace(
                '/' + locale + (r.participantType === 'account' ? '/app/duo?session=' : '/duo/room/') + r.id
            )
    });
    return (
        <div className="question-reader">
            <h1>{ar ? 'دعوة دويتو' : 'Private Duo invitation'}</h1>
            <p>{ar ? 'ادخل الجلسة مع صاحب الدعوة.' : 'Join the host for a private conversation.'}</p>
            <div className="button-row">
                <button
                    className="button primary"
                    disabled={join.isPending}
                    onClick={() => join.mutate(false)}
                >
                    {ar ? 'ادخل بحسابك' : 'Join with my account'}
                </button>
                <button
                    className="button secondary"
                    disabled={join.isPending}
                    onClick={() => join.mutate(true)}
                >
                    {ar ? 'ادخل كضيف' : 'Join as guest'}
                </button>
            </div>
            {join.isError && <Failure error={join.error} />}
        </div>
    );
}
