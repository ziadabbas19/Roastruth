'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLocale } from 'next-intl';
import { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
    Bookmark,
    Shuffle,
    ArrowRight,
    PenLine,
    Users,
    Search,
    SlidersHorizontal,
    ChevronDown,
    Share2,
    Layers3
} from 'lucide-react';
import { publicApi, productApi } from '@/lib/api';
import { profileQuery } from '@/lib/queries';
import { Failure, Loading } from '@/components/feedback';
import { useOverlay } from '@/components/overlay';
import { PackIcon, packOrder } from './pack-art';
import { label, type Category, type Question, type Collection } from './types';

type QuestionPage = { questions: Question[]; total: number };

export default function Explore({
    privateView = false,
    initial
}: {
    privateView?: boolean;
    initial?: { categories: Category[]; questions: QuestionPage };
}) {
    const locale = useLocale(),
        ar = locale === 'ar',
        args = useSearchParams(),
        client = useQueryClient();
    const [category, setCategory] = useState(args.get('category') || ''),
        [search, setSearch] = useState(''),
        [page, setPage] = useState(1),
        [angle, setAngle] = useState(''),
        [scenario, setScenario] = useState(''),
        [showFilters, setShowFilters] = useState(false),
        [collection, setCollection] = useState(''),
        [newName, setNewName] = useState(''),
        [onlySaved, setOnlySaved] = useState(false);
    const filterArea = useRef<HTMLDivElement>(null);
    useOverlay(showFilters, () => setShowFilters(false), filterArea);
    const cat = useQuery({
        queryKey: ['categories'],
        queryFn: async () =>
            (await publicApi.get<{ categories: Category[] }>('/library/categories')).data.categories,
        initialData: initial?.categories
    });
    const firstPage =
        !search &&
        page === 1 &&
        !angle &&
        !scenario &&
        !onlySaved &&
        category === (args.get('category') || '');
    const presets = useQuery({
        queryKey: ['presets'],
        queryFn: async () => (await publicApi.get<Question[]>('/studio/presets')).data
    });
    const seen = useRef(new Set<string>());
    const account = useQuery({ ...profileQuery, enabled: privateView });
    const packs = useQuery({
        queryKey: ['private', 'collections'],
        enabled: !!account.data,
        queryFn: async () => (await productApi.get<Collection[]>('/library/collections')).data
    });
    const qs = useQuery({
        queryKey: [
            onlySaved ? 'private' : 'public',
            'library',
            category,
            search,
            page,
            angle,
            scenario,
            onlySaved,
            collection
        ],
        queryFn: async () => {
            if (onlySaved && collection) {
                return (
                    await productApi.get<QuestionPage>(`/library/collections/${collection}/questions`, {
                        params: { page }
                    })
                ).data;
            }
            return (
                await publicApi.get<QuestionPage>('/library/questions', {
                    params: {
                        category: category || undefined,
                        search: search || undefined,
                        page,
                        angle: angle || undefined,
                        scenario: scenario || undefined,
                        discover: !angle && !scenario && !search
                    }
                })
            ).data;
        },
        initialData: firstPage ? initial?.questions : undefined
    });
    const random = useMutation({
        mutationFn: async () =>
            (
                await publicApi.get<{ questions: Question[] }>('/library/questions', {
                    params: {
                        random: true,
                        seen: [...seen.current].join(',') || undefined,
                        category: category || undefined,
                        angle: angle || undefined,
                        search: search || undefined
                    }
                })
            ).data.questions.at(0),
        onSuccess: (q) => {
            if (q?.scenarioId) seen.current.add(q.scenarioId);
        }
    });
    const save = useMutation({
        mutationFn: async (id?: string) => {
            let key = collection;
            if (!key || !id) {
                const name = id ? 'Favorites' : newName.trim();
                key = (await productApi.post<{ id: string }>('/library/collections', { name })).data.id;
                setCollection(key);
            }
            if (id) {
                const url = `/library/collections/${key}/questions/${id}`;
                if (packs.data?.find((p) => p.id === key)?.questions.includes(id))
                    await productApi.delete(url);
                else await productApi.post(url);
            }
        },
        onSuccess: async () => {
            setNewName('');
            await client.invalidateQueries({ queryKey: ['private', 'collections'] });
            await qs.refetch();
        }
    });
    const visible = random.data ? [random.data] : qs.data?.questions;
    const root = '/' + locale + '/app/';
    return (
        <div className={'app-flow explore-flow ' + (privateView ? '' : 'container section')}>
            <header className="page-heading explore-heading">
                <h1>{ar ? 'اكتشف الأسئلة' : 'Explore questions'}</h1>
                <p>
                    {ar
                        ? 'اختار سؤال يفتح كلام جديد.'
                        : 'Find a question worth starting a conversation with.'}
                </p>
            </header>
            {cat.data && (
                <section className="explore-packs" aria-label={ar ? 'مجموعات مختارة' : 'Featured packs'}>
                    <h2>{ar ? 'مجموعات مختارة' : 'Featured packs'}</h2>
                    <div className="pack-grid">
                        {packOrder
                            .flatMap((id) => cat.data.filter((c) => c.id === id))
                            .map((c) => (
                                <button
                                    className={'pack pack-' + c.id}
                                    aria-pressed={category === c.id}
                                    key={c.id}
                                    onClick={() => {
                                        setCategory(category === c.id ? '' : c.id);
                                        setPage(1);
                                        setScenario('');
                                        setOnlySaved(false);
                                        random.reset();
                                    }}
                                >
                                    <PackIcon id={c.id} />
                                    <strong>{label(c.name, locale)}</strong>
                                    <small>
                                        {c.count} {ar ? 'سؤال' : 'questions'}
                                    </small>
                                </button>
                            ))}
                    </div>
                </section>
            )}
            <details className="explore-disclosure">
                <summary>
                    <Layers3 size={17} />
                    {ar ? 'أسئلة سريعة' : 'Quick prompts'}
                    <ChevronDown size={16} />
                </summary>
                <div className="prompt-chips">
                    {presets.data?.map((p) => (
                        <Link
                            className="button secondary small"
                            key={p.id}
                            href={'/' + locale + '/app/studio?preset=' + p.id}
                        >
                            {label(p.category, locale)}
                        </Link>
                    ))}
                </div>
            </details>
            <div className="contents" ref={filterArea}>
                <div className="library-controls explore-toolbar">
                    <label className="explore-search">
                        <Search size={18} />
                        <span className="sr-only">{ar ? 'بحث' : 'Search'}</span>
                        <input
                            placeholder={ar ? 'دوّر على سؤال' : 'Search questions'}
                            type="search"
                            maxLength={120}
                            value={search}
                            onChange={(e) => {
                                setPage(1);
                                random.reset();
                                setSearch(e.target.value);
                                setScenario('');
                            }}
                        />
                    </label>
                    <button
                        className="button secondary"
                        aria-expanded={showFilters}
                        onClick={() => setShowFilters(!showFilters)}
                    >
                        <SlidersHorizontal size={16} />
                        {ar ? 'الفلاتر' : 'Filters'}
                    </button>
                    <button className="button secondary" onClick={() => random.mutate()}>
                        <Shuffle size={16} />
                        {ar ? 'سؤال عشوائي' : 'Random question'}
                    </button>
                </div>
                {showFilters && (
                    <div className="library-controls explore-filters">
                        {' '}
                        <label>
                            {ar ? 'المجموعة' : 'Category'}
                            <select
                                value={category}
                                onChange={(e) => {
                                    setCategory(e.target.value);
                                    setPage(1);
                                    random.reset();
                                }}
                            >
                                <option value="">{ar ? 'كل المجموعات' : 'All categories'}</option>
                                {cat.data?.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {label(c.name, locale)} ({c.count})
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            {ar ? 'زاوية النقاش' : 'Discussion angle'}
                            <select
                                value={angle}
                                onChange={(e) => {
                                    setPage(1);
                                    setAngle(e.target.value);
                                    random.reset();
                                }}
                            >
                                <option value="">{ar ? 'الكل' : 'All angles'}</option>
                                {['choice', 'changed-context', 'values', 'perspective', 'reconsider'].map(
                                    (v, i) => (
                                        <option key={v} value={v}>
                                            {ar
                                                ? [
                                                      'اختيار',
                                                      'تغيّر الظروف',
                                                      'القيم',
                                                      'وجهة نظر',
                                                      'تفكير من جديد'
                                                  ][i]
                                                : v.replace('-', ' ')}
                                        </option>
                                    )
                                )}
                            </select>
                        </label>
                    </div>
                )}
            </div>
            {scenario && (
                <button
                    className="button secondary"
                    onClick={() => {
                        setScenario('');
                        setPage(1);
                    }}
                >
                    {ar ? 'ارجع لكل الأسئلة' : 'Back to all questions'}
                </button>
            )}
            {privateView && (
                <details className="explore-disclosure">
                    <summary>
                        <Bookmark size={17} />
                        {ar ? 'المفضلة والمجموعات المحفوظة' : 'Favorites and saved collections'}
                        <ChevronDown size={16} />
                    </summary>
                    <div className="library-controls">
                        <label>
                            {ar ? 'احفظ في' : 'Save to'}
                            <select
                                value={collection}
                                onChange={(e) => {
                                    setCollection(e.target.value);
                                    setPage(1);
                                    setOnlySaved(false);
                                }}
                            >
                                <option value="">{ar ? 'المفضلة' : 'Favorites'}</option>
                                {packs.data?.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name} ({p.questions.length})
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            <input
                                type="checkbox"
                                disabled={!collection}
                                checked={onlySaved}
                                onChange={(e) => {
                                    setOnlySaved(e.target.checked);
                                    setPage(1);
                                    random.reset();
                                }}
                            />
                            {ar ? 'المحفوظ بس' : 'Show saved only'}
                        </label>
                        <label>
                            {ar ? 'مجموعة جديدة' : 'New collection'}
                            <input
                                maxLength={80}
                                value={newName}
                                onChange={(e) => setNewName(e.target.value)}
                            />
                        </label>
                        <button
                            className="button secondary"
                            disabled={!newName.trim() || save.isPending}
                            onClick={() => save.mutate(undefined)}
                        >
                            {ar ? 'اعملها' : 'Create collection'}
                        </button>
                    </div>
                </details>
            )}
            {[cat, qs, save, random, packs].map((q, i) =>
                q.isError ? <Failure key={i} error={q.error} /> : null
            )}
            {qs.isPending ? (
                <Loading />
            ) : (
                <>
                    {' '}
                    {random.isSuccess && !random.data && (
                        <p>
                            {ar ? 'خلصت المواقف المطابقة.' : 'You have seen every matching scenario.'}{' '}
                            <button
                                onClick={() => {
                                    seen.current.clear();
                                    random.reset();
                                }}
                            >
                                {ar ? 'ابدأ من جديد' : 'Start again'}
                            </button>
                        </p>
                    )}
                    <div className="shelf-heading">
                        <strong>
                            {scenario
                                ? ar
                                    ? 'زوايا تانية'
                                    : 'Related angles'
                                : category || search || angle || onlySaved
                                  ? ar
                                      ? 'الأسئلة'
                                      : 'Questions'
                                  : ar
                                    ? 'أسئلة مختارة ليك'
                                    : 'Recommended questions'}
                        </strong>
                        {random.data && (
                            <button onClick={() => random.reset()}>{ar ? 'رجوع للكل' : 'Show all'}</button>
                        )}
                    </div>
                    <div className="question-list">
                        {visible?.map((q) => (
                            <article className="question-entry" key={q.id}>
                                <small>
                                    <PackIcon id={q.categoryId || ''} size={15} />
                                    {label(q.category, locale)}
                                </small>
                                <h2>{label(q.question, locale)}</h2>
                                <details className="question-choices">
                                    <summary>
                                        {ar ? 'شوف الاختيارات' : 'View answer choices'}
                                        <ChevronDown size={15} />
                                    </summary>
                                    <ul>
                                        {q.options.map((o) => (
                                            <li key={o.id}>{label(o.label, locale)}</li>
                                        ))}
                                    </ul>
                                    {q.scenarioId && !scenario && (
                                        <button
                                            className="text-link"
                                            onClick={() => {
                                                setScenario(q.scenarioId || '');
                                                setCategory('');
                                                setSearch('');
                                                setAngle('');
                                                setOnlySaved(false);
                                                setPage(1);
                                                random.reset();
                                            }}
                                        >
                                            {ar ? 'شوف زوايا تانية' : 'Explore related angles'}
                                        </button>
                                    )}
                                </details>
                                <div className="button-row">
                                    <Link className="text-link" href={root + 'studio?question=' + q.id}>
                                        <PenLine size={15} />
                                        {ar ? 'الاستوديو' : 'Studio'}
                                    </Link>
                                    <Link
                                        className="text-link"
                                        href={root + 'studio?question=' + q.id + '&share=1'}
                                    >
                                        <Share2 size={15} />
                                        {ar ? 'شارك' : 'Share'}
                                    </Link>
                                    <Link className="text-link" href={root + 'duo?question=' + q.id}>
                                        <Users size={15} />
                                        Duo
                                    </Link>
                                    {privateView ? (
                                        <button
                                            className="text-link"
                                            disabled={save.isPending}
                                            onClick={() => save.mutate(q.id)}
                                        >
                                            <Bookmark size={15} />
                                            {packs.data
                                                ?.find((p) =>
                                                    collection ? p.id === collection : p.name === 'Favorites'
                                                )
                                                ?.questions.includes(q.id)
                                                ? ar
                                                    ? 'محفوظ'
                                                    : 'Saved'
                                                : ar
                                                  ? 'احفظ'
                                                  : 'Save'}
                                        </button>
                                    ) : (
                                        <Link className="text-link" href={root + 'explore'}>
                                            <Bookmark size={15} aria-hidden="true" />
                                            {ar ? 'احفظ' : 'Save'}
                                        </Link>
                                    )}
                                </div>
                            </article>
                        ))}
                    </div>
                    {!visible?.length && <p>{ar ? 'مفيش أسئلة مطابقة.' : 'No matching questions.'}</p>}
                    {!random.data && (
                        <div className="button-row">
                            <button
                                className="button secondary"
                                disabled={page === 1}
                                onClick={() => setPage(page - 1)}
                            >
                                {ar ? 'السابق' : 'Previous'}
                            </button>
                            <span>{page}</span>
                            <button
                                className="button secondary"
                                disabled={page * 12 >= (qs.data?.total || 0)}
                                onClick={() => setPage(page + 1)}
                            >
                                {ar ? 'التالي' : 'Next'} <ArrowRight size={15} />
                            </button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
