'use client';

import { useId, useRef } from 'react';
import { useMotionValueEvent, useReducedMotion, useSpring } from 'motion/react';

export function ConversationArt() {
    const base = useId();
    const group = useRef<SVGGElement>(null);
    const x = useSpring(0, { stiffness: 125, damping: 19, mass: 0.6 });
    const y = useSpring(0, { stiffness: 125, damping: 19, mass: 0.6 });
    const reduced = useReducedMotion();
    function move() {
        group.current?.setAttribute('transform', `translate(${x.get()} ${y.get()})`);
    }
    useMotionValueEvent(x, 'change', move);
    useMotionValueEvent(y, 'change', move);

    return (
        <div
            className="conversation-art"
            aria-hidden="true"
            onPointerMove={(event) => {
                if (
                    reduced ||
                    event.pointerType !== 'mouse' ||
                    !matchMedia('(hover: hover) and (pointer: fine)').matches
                )
                    return;
                const box = event.currentTarget.getBoundingClientRect();
                x.set(((event.clientX - box.left - box.width / 2) / box.width) * 22);
                y.set(((event.clientY - box.top - box.height / 2) / box.height) * 16);
            }}
            onPointerLeave={() => {
                x.set(0);
                y.set(0);
            }}
        >
            <svg viewBox="0 0 544 408" width="544" height="408" focusable="false">
                <defs>
                    <linearGradient id={base + '-main'} x2=".75" y2="1">
                        <stop offset="0" className="art-main-top" />
                        <stop offset="1" className="art-main-bottom" />
                    </linearGradient>
                    <linearGradient id={base + '-satellite'} x2=".8" y2="1">
                        <stop offset="0" className="art-satellite-top" />
                        <stop offset="1" className="art-satellite-bottom" />
                    </linearGradient>
                    <linearGradient id={base + '-orbit'} x2="1" y2=".55">
                        <stop offset="0" stopColor="#2563eb" />
                        <stop offset=".58" stopColor="#3c95f8" />
                        <stop offset="1" stopColor="#5fc8fc" />
                    </linearGradient>
                </defs>
                <path
                    className="art-trail"
                    d="M84 330c-42-59 279-192 398-141 46 20-30 88-171 133-105 33-207 40-227 8Z"
                />
                <g ref={group}>
                    <path
                        className="art-orbit"
                        stroke={`url(#${base}-orbit)`}
                        d="M125 328c0-14 24-34 63-57m237-59c44-4 72 1 77 14 12 29-62 81-165 116-100 34-195 43-213 16-4-7-4-15 1-30"
                    />
                    <g className="art-bubble art-bubble-primary">
                        <path
                            className="art-side"
                            d="M214 130h159q45 0 45 45v55q0 45-45 45H256l-33 26v-26h-9q-45 0-45-45v-55q0-45 45-45Z"
                        />
                        <path
                            className="art-main-shape"
                            fill={`url(#${base}-main)`}
                            d="M195 111h153q46 0 46 46v57q0 46-46 46H219l-37 31v-31q-35-6-35-46v-57q0-46 48-46Z"
                        />
                        <g className="art-typing">
                            <circle cx="216" cy="185" r="13" />
                            <circle cx="270" cy="185" r="13" />
                            <circle cx="324" cy="185" r="13" />
                        </g>
                    </g>
                    <g className="art-bubble art-bubble-heart">
                        <path
                            fill={`url(#${base}-satellite)`}
                            d="M72 61h58q20 0 20 20v37q0 21-20 21h-8l-4 15-18-15H72q-20 0-20-21V81q0-20 20-20Z"
                        />
                        <path
                            className="art-detail"
                            d="M101 120c-7-4-21-14-21-25 0-10 13-15 21-4 9-11 21-6 21 4 0 11-13 21-21 25Z"
                        />
                    </g>
                    <g className="art-bubble art-bubble-question">
                        <path
                            fill={`url(#${base}-satellite)`}
                            d="M419 58h57q20 0 20 21v36q0 21-20 21h-29l-19 14v-14h-9q-20 0-20-21V79q0-21 20-21Z"
                        />
                        <path
                            className="art-detail"
                            d="M451 76c-11-1-19 5-20 15h9c1-5 4-7 9-7s7 3 7 6c0 6-11 7-11 16v3h8v-2c0-6 12-7 12-18 0-8-6-13-14-13Zm-2 38a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z"
                        />
                    </g>
                    <g className="art-bubble art-bubble-small">
                        <path
                            fill={`url(#${base}-satellite)`}
                            d="M62 235h49q14 0 14 14v20q0 14-14 14H92l-12 13v-13H62q-14 0-14-14v-20q0-14 14-14Z"
                        />
                        <g className="art-detail">
                            <circle cx="69" cy="259" r="4" />
                            <circle cx="85" cy="259" r="4" />
                            <circle cx="101" cy="259" r="4" />
                        </g>
                    </g>
                    <path
                        className="art-sparks"
                        d="m302 67 6-21m13 28 14-14m-5 26 21-8M463 284l12 10m-24-1 4 15"
                    />
                </g>
            </svg>
        </div>
    );
}
