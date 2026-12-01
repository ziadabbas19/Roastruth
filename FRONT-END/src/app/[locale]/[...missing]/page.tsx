import { notFound } from 'next/navigation';

/** Unknown paths at any depth get the localized "not found" page instead of the framework default. */
export default function Missing() {
    notFound();
}
