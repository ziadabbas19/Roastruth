'use client';

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { usePathname, useRouter } from 'next/navigation';

/**
 * Shared dismissal for menus and dialogs. An open overlay closes on a tap outside it, on Escape,
 * on the browser back button and when the page changes. Opening one closes any open menu, so only
 * one menu is open at a time; a dialog may still stack on another dialog, such as a confirmation.
 */
type Kind = 'menu' | 'dialog';
interface Layer {
    kind: Kind;
    root: RefObject<HTMLElement | null>;
    close: () => void;
}

const layers: Layer[] = [];
const marker = 'roastruthOverlay';
/** Our own step back is in flight; a navigation started meanwhile waits for it in `pending`. */
let steppingBack = false;
let pending: (() => void) | undefined;
let navigate: ((href: string) => void) | undefined;
let timer: number | undefined;

const inHistory = () => Boolean((window.history.state as Record<string, unknown> | null)?.[marker]);
const pushEntry = () => window.history.pushState({ ...window.history.state, [marker]: true }, '');
function stepBack() {
    if (steppingBack) return;
    steppingBack = true;
    window.history.back();
}

/**
 * Closes every overlay, then navigates. The overlay's history entry is left first, because a step
 * back cancels a page load that has already started. Use it for any `window.location` navigation
 * that can happen while a menu or dialog is open.
 */
export function leaveOverlays(go: () => void) {
    // An entry kept from before a reload has no listener yet, and nothing steps back from it.
    if (!watchingHistory || (!steppingBack && !inHistory())) return go();
    pending = go;
    stepBack();
    for (const item of [...layers].reverse()) item.close();
}

/**
 * One history entry stands for all open overlays, so the back button closes the top one. The entry
 * is added as soon as an overlay opens and removed a moment after the last one closes, which lets a
 * menu hand over to a dialog without a history step.
 */
function syncHistory(afterPop = false) {
    window.clearTimeout(timer);
    if (steppingBack) return;
    if (layers.length && !inHistory() && !afterPop) return pushEntry();
    timer = window.setTimeout(() => {
        if (steppingBack) return;
        if (layers.length && !inHistory()) pushEntry();
        else if (!layers.length && inHistory() && !afterPop) stepBack();
    });
}

function onPopState() {
    if (steppingBack) {
        steppingBack = false;
        const go = pending;
        pending = undefined;
        if (go) go();
        else if (layers.length && !inHistory()) pushEntry();
        return;
    }
    layers.at(-1)?.close();
    syncHistory(true);
}

/** How to follow a link that opens in this tab. The language link navigates by itself. */
function linkNavigation(event: MouseEvent) {
    const link = (event.target as Element).closest('a[href]');
    if (
        !(link instanceof HTMLAnchorElement) ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        link.target ||
        link.hasAttribute('download') ||
        link.hasAttribute('hreflang')
    )
        return undefined;
    const { href, origin, pathname, search, hash } = link;
    // The staff console can have its own host, which the router cannot open.
    return origin === window.location.origin
        ? () => navigate?.(pathname + search + hash)
        : () => window.location.assign(href);
}

function onClick(event: MouseEvent) {
    const layer = layers.at(-1);
    const root = layer?.root.current;
    if (!layer || !root || !(event.target instanceof Node)) return;
    // A link inside the overlay or outside a menu.
    const go = inHistory() && !steppingBack ? linkNavigation(event) : undefined;
    if (go && (layer.kind === 'menu' || root.contains(event.target))) {
        event.preventDefault();
        leaveOverlays(go);
        return;
    }
    // A modal dialog receives clicks on its backdrop as clicks on itself, outside its box.
    if (layer.kind === 'dialog' && event.target === root) {
        const box = root.getBoundingClientRect();
        const outside =
            event.clientX < box.left ||
            event.clientX > box.right ||
            event.clientY < box.top ||
            event.clientY > box.bottom;
        if (outside) layer.close();
        return;
    }
    if (layer.kind === 'menu' && !root.contains(event.target)) layer.close();
}

function onKeyDown(event: KeyboardEvent) {
    const layer = layers.at(-1);
    // Dialogs close through their native cancel event.
    if (event.key !== 'Escape' || layer?.kind !== 'menu') return;
    event.preventDefault();
    layer.close();
    layer.root.current?.querySelector<HTMLElement>('summary, [aria-expanded]')?.focus();
}

let watchingHistory = false;
function listen(on: boolean) {
    // Kept once added: the history step for the last closed overlay arrives after it is gone.
    if (!watchingHistory) window.addEventListener('popstate', onPopState);
    watchingHistory = true;
    if (on) {
        document.addEventListener('click', onClick, true);
        document.addEventListener('keydown', onKeyDown);
    } else {
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('keydown', onKeyDown);
    }
}

/** Registers an open menu or dialog with the shared dismissal behaviour. */
export function useOverlay(
    open: boolean,
    close: () => void,
    root: RefObject<HTMLElement | null>,
    kind: Kind = 'menu'
) {
    const latest = useRef(close);
    useEffect(() => {
        latest.current = close;
    });
    const path = usePathname();
    const router = useRouter();
    const openedAt = useRef(path);
    useEffect(() => {
        if (!open) return;
        const layer: Layer = { kind, root, close: () => latest.current() };
        navigate = router.push;
        // Other menus close, except one this menu opens inside, such as the theme picker in the phone menu.
        const inside = (item: Layer) => Boolean(root.current && item.root.current?.contains(root.current));
        for (const other of layers.filter((item) => item.kind === 'menu' && !inside(item))) other.close();
        if (!layers.length) listen(true);
        layers.push(layer);
        syncHistory();
        return () => {
            layers.splice(layers.indexOf(layer), 1);
            if (!layers.length) listen(false);
            syncHistory();
        };
    }, [open, kind, root, router]);
    useEffect(() => {
        if (open && path !== openedAt.current) latest.current();
        openedAt.current = path;
    }, [open, path]);
}

/**
 * A trigger with a floating panel, built on a native disclosure so it works before scripts load.
 * Choosing a link or button in the panel closes it unless `keepOpen` is set. A `lazy` panel renders
 * its content only once first opened, so data it needs is not fetched with every page.
 */
export function Popover({
    className,
    summary,
    summaryClassName,
    label,
    panelClassName,
    keepOpen = false,
    lazy = false,
    children
}: {
    className: string;
    summary: ReactNode;
    summaryClassName?: string;
    label?: string;
    panelClassName: string;
    keepOpen?: boolean;
    lazy?: boolean;
    children: ReactNode;
}) {
    const [open, setOpen] = useState(false);
    const [opened, setOpened] = useState(false);
    if (open && !opened) setOpened(true);
    const ref = useRef<HTMLDetailsElement>(null);
    useOverlay(open, () => setOpen(false), ref);
    return (
        <details
            ref={ref}
            className={className}
            open={open}
            onToggle={(event) => setOpen(event.currentTarget.open)}
            onBlur={(event) => {
                if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
            }}
        >
            <summary className={summaryClassName} aria-label={label}>
                {summary}
            </summary>
            <div
                className={panelClassName}
                onClick={(event) => {
                    if (!keepOpen && (event.target as Element).closest('a, button')) setOpen(false);
                }}
            >
                {(!lazy || opened) && children}
            </div>
        </details>
    );
}
