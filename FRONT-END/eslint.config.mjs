import { defineConfig, globalIgnores } from 'eslint/config';
import next from 'eslint-config-next/core-web-vitals';
import typescript from 'eslint-config-next/typescript';

export default defineConfig([
    ...next,
    ...typescript,
    {
        files: ['src/**/*.{ts,tsx}'],
        ignores: ['src/lib/date-time.ts'],
        rules: {
            'no-restricted-properties': [
                'error',
                ...['dateTime', 'dateTimeRange'].map((property) => ({
                    object: 'format',
                    property,
                    message:
                        'Show dates with LocalTime or useDateTimeFormatter so the viewer time zone applies.'
                })),
                ...['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'].map((property) => ({
                    property,
                    message:
                        'Show dates with LocalTime or useDateTimeFormatter so the viewer time zone applies.'
                }))
            ]
        }
    },
    globalIgnores([
        '.next/**',
        'next-env.d.ts',
        'build/**',
        '.npm-cache/**',
        '.cache/**',
        '.postgres-test-*/**'
    ])
]);
