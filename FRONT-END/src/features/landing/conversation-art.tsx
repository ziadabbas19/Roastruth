export function ConversationArt() {
    return (
        <svg className="hero-art" viewBox="0 0 640 390" aria-hidden="true" focusable="false">
            <defs>
                <clipPath id="hero-card-edge">
                    <rect x="225" y="36" width="190" height="292" rx="19" />
                </clipPath>
                <linearGradient id="hero-orbit" x2="1" y2=".5">
                    <stop stopColor="#8f4036" stopOpacity=".12" />
                    <stop offset=".48" stopColor="#d08976" stopOpacity=".85" />
                    <stop offset="1" stopColor="#a7675d" stopOpacity=".35" />
                </linearGradient>
                <linearGradient id="hero-rim" x2="1" y2="1">
                    <stop stopColor="#e5a490" />
                    <stop offset=".32" stopColor="#a56154" />
                    <stop offset=".8" stopColor="#581f21" />
                    <stop offset="1" stopColor="#9e5046" />
                </linearGradient>
                <radialGradient id="hero-air" cy=".63">
                    <stop stopColor="#8b4438" stopOpacity=".32" />
                    <stop offset="1" stopColor="#8b4438" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="plaque" x2=".9" y2="1" gradientUnits="objectBoundingBox">
                    <stop stopColor="#73352f" />
                    <stop offset=".23" stopColor="#451d1d" />
                    <stop offset=".62" stopColor="#1c1011" />
                    <stop offset="1" stopColor="#291616" />
                </linearGradient>
                <linearGradient id="disc" x2=".7" y2="1">
                    <stop stopColor="#a44941" stopOpacity=".7" />
                    <stop offset="1" stopColor="#722929" stopOpacity=".04" />
                </linearGradient>
                <radialGradient id="glancing-light" cx=".12" cy="0" r=".95">
                    <stop stopColor="#f4bb93" stopOpacity=".22" />
                    <stop offset=".62" stopColor="#93534a" stopOpacity=".04" />
                    <stop offset="1" stopColor="#1c1113" stopOpacity=".42" />
                </radialGradient>
                <radialGradient id="contact">
                    <stop stopColor="#160d0e" stopOpacity=".8" />
                    <stop offset="1" stopColor="#1d1011" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="ground">
                    <stop stopColor="#431a19" stopOpacity=".65" />
                    <stop offset="1" stopColor="#884c40" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="glass" x2="1" y2="1">
                    <stop stopColor="#bd8c7b" stopOpacity=".48" />
                    <stop offset="1" stopColor="#8c5c53" stopOpacity=".22" />
                </linearGradient>
            </defs>
            <ellipse cx="344" cy="255" rx="285" ry="110" fill="url(#hero-air)" />
            <ellipse cx="333" cy="352" rx="272" ry="25" fill="url(#ground)" />
            <ellipse cx="321" cy="346" rx="127" ry="11" fill="url(#contact)" />
            <circle cx="451" cy="138" r="100" fill="url(#disc)" />
            <ellipse
                cx="316"
                cy="212"
                rx="285"
                ry="63"
                transform="rotate(-13 316 212)"
                fill="none"
                stroke="url(#hero-orbit)"
                strokeWidth="1"
            />
            <g fill="var(--accent)">
                <circle cx="96" cy="226" r="4" />
                <circle cx="526" cy="139" r="4" />
            </g>
            <g className="art-bubble-primary">
                <g transform="rotate(15 320 189)">
                    <rect
                        x="230"
                        y="40"
                        width="190"
                        height="292"
                        rx="19"
                        fill="#160d0f"
                        stroke="#6b3330"
                        strokeWidth="1.3"
                    />
                    <rect
                        x="225"
                        y="36"
                        width="190"
                        height="292"
                        rx="19"
                        fill="url(#plaque)"
                        stroke="url(#hero-rim)"
                        strokeWidth="1.6"
                    />
                    <rect x="226" y="37" width="188" height="290" rx="18" fill="url(#glancing-light)" />
                    <image
                        href="/brand-grain.webp"
                        x="225"
                        y="36"
                        width="190"
                        height="292"
                        preserveAspectRatio="xMidYMid slice"
                        opacity=".72"
                        clipPath="url(#hero-card-edge)"
                    />
                    <path
                        d="M231 51q2-12 14-12h102"
                        fill="none"
                        stroke="#f1c0a0"
                        strokeOpacity=".42"
                        strokeWidth="1"
                    />
                    <image href="/brand-symbol-cream.svg" x="275" y="132" width="91" height="98" />
                </g>
            </g>
            <g fill="url(#glass)" stroke="#ac8174" strokeWidth="1">
                <path d="M93 76h73q14 0 14 14v30q0 13-14 13h-2v14l-17-14H93q-14 0-14-14V90q0-14 14-14Z" />
                <path d="M467 222h87q14 0 14 14v35q0 13-14 13h-63l-19 14v-14h-5q-14 0-14-14v-34q0-14 14-14Z" />
            </g>
            <path
                d="M50 268C150 309 437 238 569 162"
                fill="none"
                stroke="url(#hero-orbit)"
                strokeWidth=".7"
            />
            <g fill="#b18f82">
                <circle cx="110" cy="105" r="4" />
                <circle cx="129" cy="105" r="4" />
                <circle cx="148" cy="105" r="4" />
            </g>
            <path
                d="M477 246h66m-66 13h44"
                fill="none"
                stroke="#b18f82"
                strokeWidth="4"
                strokeLinecap="round"
            />
        </svg>
    );
}
