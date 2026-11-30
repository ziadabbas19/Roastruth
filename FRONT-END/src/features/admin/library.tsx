'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Failure, Loading } from '@/components/feedback';
import { label, type Localized } from '@/features/library/types';
import { createQuestion, getQuestions, updateQuestion, type LibraryQuestion } from '@/lib/admin-api';

type Text = { en: string; ar: string };
const blank = (): Text => ({ en: '', ar: '' });
const complete = (value: Text) => Boolean(value.en.trim() && value.ar.trim());
const toText = (value: Localized): Text => ({ en: value.en ?? '', ar: value.ar ?? '' });

function Bilingual({
    legend,
    value,
    onChange
}: {
    legend: string;
    value: Text;
    onChange: (value: Text) => void;
}) {
    return (
        <fieldset className="admin-bilingual">
            <legend>{legend}</legend>
            {(['en', 'ar'] as const).map((language) => (
                <label key={language} className="field">
                    {language === 'en' ? 'English' : 'العربية'}
                    <textarea
                        rows={2}
                        maxLength={1000}
                        lang={language}
                        dir={language === 'ar' ? 'rtl' : 'ltr'}
                        value={value[language]}
                        onChange={(event) => onChange({ ...value, [language]: event.target.value })}
                    />
                </label>
            ))}
        </fieldset>
    );
}

/** Creates a question, or edits text and option labels of an existing one. */
function QuestionForm({
    categories,
    question,
    onDone
}: {
    categories: { id: string; name: Localized }[];
    question?: LibraryQuestion;
    onDone: () => void;
}) {
    const t = useTranslations('admin');
    const common = useTranslations('common');
    const locale = useLocale();
    const client = useQueryClient();
    const editable = question?.options.filter((option) => !option.allowsFreeText);
    const [categoryId, setCategoryId] = useState(question?.categoryId ?? categories[0]?.id ?? '');
    const [text, setText] = useState<Text>(question ? toText(question.question) : blank());
    const [options, setOptions] = useState<Text[]>(
        editable?.map((option) => toText(option.label)) ?? [blank(), blank()]
    );
    const save = useMutation({
        mutationFn: () =>
            question
                ? updateQuestion(question.id, {
                      categoryId,
                      question: text,
                      options: editable!.map((option, index) => ({ id: option.id, label: options[index] }))
                  })
                : createQuestion({ categoryId, question: text, options }),
        async onSuccess() {
            toast.success(common('done'));
            await client.invalidateQueries({ queryKey: ['private', 'admin', 'library'] });
            onDone();
        }
    });
    return (
        <form
            className="form-stack panel admin-section"
            onSubmit={(event) => {
                event.preventDefault();
                save.mutate();
            }}
        >
            <label className="field">
                {t('category')}
                <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
                    {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                            {label(category.name, locale)}
                        </option>
                    ))}
                </select>
            </label>
            <Bilingual legend={t('questionText')} value={text} onChange={setText} />
            {options.map((option, index) => (
                <Bilingual
                    key={index}
                    legend={t('option', { number: index + 1 })}
                    value={option}
                    onChange={(value) => setOptions(options.map((item, at) => (at === index ? value : item)))}
                />
            ))}
            <p className="fine-print">{t('otherOption')}</p>
            {!question && (
                <div className="button-row">
                    {options.length < 3 && (
                        <button
                            type="button"
                            className="button secondary small"
                            onClick={() => setOptions([...options, blank()])}
                        >
                            {t('addOption')}
                        </button>
                    )}
                    {options.length > 2 && (
                        <button
                            type="button"
                            className="button secondary small"
                            onClick={() => setOptions(options.slice(0, -1))}
                        >
                            {t('removeOption')}
                        </button>
                    )}
                </div>
            )}
            {save.isError && <Failure error={save.error} />}
            <div className="button-row">
                <button
                    className="button primary"
                    disabled={save.isPending || !complete(text) || !options.every(complete)}
                >
                    {save.isPending ? common('loading') : common('save')}
                </button>
                <button type="button" className="button secondary" onClick={onDone}>
                    {common('cancel')}
                </button>
            </div>
        </form>
    );
}

export default function AdminLibrary() {
    const t = useTranslations('admin');
    const locale = useLocale();
    const client = useQueryClient();
    const [search, setSearch] = useState('');
    const [filters, setFilters] = useState({
        q: '',
        category: '',
        status: 'all' as 'all' | 'active' | 'disabled',
        page: 1
    });
    const [editing, setEditing] = useState<string>();
    const [categories, setCategories] = useState<{ id: string; name: Localized }[]>([]);
    const list = useQuery({
        queryKey: ['private', 'admin', 'library', filters],
        queryFn: async ({ signal }) => {
            const result = await getQuestions(filters, signal);
            if (result.categories) setCategories(result.categories);
            return result;
        },
        placeholderData: keepPreviousData
    });
    const toggle = useMutation({
        mutationFn: (question: LibraryQuestion) =>
            updateQuestion(question.id, { disabled: !question.disabled }),
        onSuccess: () => client.invalidateQueries({ queryKey: ['private', 'admin', 'library'] })
    });
    const update = (changes: Partial<typeof filters>) => setFilters({ ...filters, page: 1, ...changes });
    const categoryName = (id: string) => {
        const category = categories.find((item) => item.id === id);
        return category ? label(category.name, locale) : id;
    };
    return (
        <div className="app-flow">
            <header className="page-heading admin-heading">
                <div>
                    <h1>{t('library')}</h1>
                    <p>{t('libraryIntro')}</p>
                </div>
                {categories.length > 0 && editing !== 'new' && (
                    <button type="button" className="button primary" onClick={() => setEditing('new')}>
                        {t('newQuestion')}
                    </button>
                )}
            </header>
            {editing === 'new' && (
                <QuestionForm categories={categories} onDone={() => setEditing(undefined)} />
            )}
            <form
                className="admin-filters"
                role="search"
                onSubmit={(event) => {
                    event.preventDefault();
                    update({ q: search.trim() });
                }}
            >
                <label className="field">
                    {t('search')}
                    <input
                        type="search"
                        value={search}
                        maxLength={120}
                        onChange={(event) => setSearch(event.target.value)}
                    />
                </label>
                <label className="field">
                    {t('category')}
                    <select
                        value={filters.category}
                        onChange={(event) => update({ category: event.target.value })}
                    >
                        <option value="">{t('allCategories')}</option>
                        {categories.map((category) => (
                            <option key={category.id} value={category.id}>
                                {label(category.name, locale)}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="field">
                    {t('status')}
                    <select
                        value={filters.status}
                        onChange={(event) => update({ status: event.target.value as typeof filters.status })}
                    >
                        {(['all', 'active', 'disabled'] as const).map((key) => (
                            <option key={key} value={key}>
                                {t('questionStatus.' + key)}
                            </option>
                        ))}
                    </select>
                </label>
            </form>
            {list.isPending ? (
                <Loading block />
            ) : list.isError ? (
                <Failure error={list.error} retry={() => void list.refetch()} />
            ) : list.data.questions.length ? (
                <ul className="message-list">
                    {list.data.questions.map((question) =>
                        editing === question.id ? (
                            <li key={question.id}>
                                <QuestionForm
                                    categories={categories}
                                    question={question}
                                    onDone={() => setEditing(undefined)}
                                />
                            </li>
                        ) : (
                            <li key={question.id} className="panel message-card">
                                <header>
                                    <div>
                                        <strong>{categoryName(question.categoryId)}</strong>
                                        {question.custom && <span className="badge">{t('custom')}</span>}
                                        {question.disabled && (
                                            <span className="badge suspended">
                                                {t('questionStatus.disabled')}
                                            </span>
                                        )}
                                    </div>
                                    <code dir="ltr">{question.id}</code>
                                </header>
                                <p className="message-content" dir="ltr" lang="en">
                                    {question.question.en}
                                </p>
                                <p className="message-content" dir="rtl" lang="ar">
                                    {question.question.ar}
                                </p>
                                <div className="button-row">
                                    <button
                                        type="button"
                                        className="button secondary small"
                                        onClick={() => setEditing(question.id)}
                                    >
                                        {t('edit')}
                                    </button>
                                    <button
                                        type="button"
                                        className="button secondary small"
                                        disabled={toggle.isPending}
                                        onClick={() => toggle.mutate(question)}
                                    >
                                        {t(question.disabled ? 'enable' : 'disable')}
                                    </button>
                                </div>
                            </li>
                        )
                    )}
                </ul>
            ) : (
                <p className="panel empty">{t('noQuestions')}</p>
            )}
            {toggle.isError && <Failure error={toggle.error} />}
            {list.data && (
                <div className="button-row admin-pager">
                    <button
                        type="button"
                        className="button secondary"
                        disabled={filters.page === 1}
                        onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
                    >
                        {t('previous')}
                    </button>
                    <span>{t('page', { page: filters.page })}</span>
                    <button
                        type="button"
                        className="button secondary"
                        disabled={!list.data.hasMore}
                        onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
                    >
                        {t('next')}
                    </button>
                </div>
            )}
        </div>
    );
}
