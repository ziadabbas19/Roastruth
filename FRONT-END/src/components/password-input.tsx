'use client';

import { useId, useState, type ComponentPropsWithRef } from 'react';
import { Check, Eye, EyeOff } from 'lucide-react';
import { useTranslations } from 'next-intl';

export function passwordRules(value: string) {
    return {
        length: Array.from(value).length >= 12,
        bytes: new TextEncoder().encode(value).length <= 72 && !/[\uD800-\uDFFF]/u.test(value),
        lowercase: /\p{Ll}/u.test(value),
        uppercase: /\p{Lu}/u.test(value),
        number: /\p{Nd}/u.test(value),
        special: /[\p{P}\p{S}]/u.test(value)
    };
}
export const validNewPassword = (value: string) => Object.values(passwordRules(value)).every(Boolean);

export function PasswordInput({
    label,
    input,
    mode,
    error,
    requirements,
    matches
}: {
    label: string;
    input: ComponentPropsWithRef<'input'>;
    mode: 'new-password' | 'current-password';
    error?: string;
    requirements?: string;
    matches?: boolean;
}) {
    const t = useTranslations('auth');
    const id = useId();
    const [visible, setVisible] = useState(false);
    const description = id + '-description';
    const rules = requirements === undefined ? undefined : passwordRules(requirements);
    return (
        <div className="field">
            <label htmlFor={id}>{label}</label>
            <div className="password-wrap">
                <input
                    {...input}
                    id={id}
                    type={visible ? 'text' : 'password'}
                    autoComplete={mode}
                    aria-invalid={Boolean(error) || matches === false}
                    aria-describedby={error || rules || matches !== undefined ? description : undefined}
                />
                <button
                    type="button"
                    className="icon-button"
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => setVisible((value) => !value)}
                    aria-label={
                        label === t('password')
                            ? t(visible ? 'hide' : 'show')
                            : t(visible ? 'hideField' : 'showField', { field: label })
                    }
                >
                    {visible ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                </button>
            </div>
            {(error || rules || matches !== undefined) && (
                <div id={description}>
                    {rules && (
                        <ul className="password-requirements" aria-label={t('passwordRequirements')}>
                            {(
                                ['lowercase', 'uppercase', 'number', 'special', 'length', 'bytes'] as const
                            ).map((key) => (
                                <li key={key} data-met={rules[key] && Boolean(requirements)}>
                                    {rules[key] && requirements && <Check size={13} aria-hidden="true" />}
                                    {t(key)}
                                    <span className="sr-only">
                                        {' '}
                                        {t(
                                            rules[key] && requirements
                                                ? 'requirementMet'
                                                : 'requirementPending'
                                        )}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                    {error && <small className="field-error">{error}</small>}
                    {matches !== undefined && (
                        <small className={matches ? undefined : 'field-error'} role="status">
                            {t(matches ? 'passwordsMatch' : 'passwordMismatch')}
                        </small>
                    )}
                </div>
            )}
        </div>
    );
}
