export const cardStyles = {
    signature: {
        en: 'Signature Burgundy',
        ar: 'نبيتي أساسي',
        color: '#461b20',
        font: 'sans',
        align: 'start'
    },
    editorial: { en: 'Editorial Cream', ar: 'ورق كريمي', color: '#eee3ce', font: 'serif', align: 'start' },
    cinematic: { en: 'Cinematic Dark', ar: 'سينمائي غامق', color: '#28191c', font: 'sans', align: 'center' },
    clean: { en: 'Minimal', ar: 'بسيط', color: '#e7ddd1', font: 'sans', align: 'start' },
    midnight: { en: 'Midnight', ar: 'نص الليل', color: '#1c171d', font: 'serif', align: 'center' },
    vintage: { en: 'Vintage', ar: 'كلاسيكي', color: '#dbc2a4', font: 'serif', align: 'center' },
    abstract: { en: 'Abstract', ar: 'تجريدي', color: '#482e3a', font: 'sans', align: 'start' },
    glass: { en: 'Modern Glass', ar: 'زجاج عصري', color: '#282826', font: 'sans', align: 'center' },
    bold: { en: 'Bold Typography', ar: 'خط عريض', color: '#591f24', font: 'sans', align: 'end' },
    mono: { en: 'Monochrome', ar: 'أبيض وأسود', color: '#242021', font: 'mono', align: 'start' },
    photo: { en: 'Personal Photo', ar: 'صورة شخصية', color: '#372721', font: 'sans', align: 'start' },
    duo: { en: 'Duo', ar: 'دويتو', color: '#392326', font: 'sans', align: 'center' }
} as const;

export type CardStyle = keyof typeof cardStyles;

export function cardDecoration(style: string, w: number, h: number, ink: string) {
    const rule = (x: number, y: number, width: number, height: number) =>
        `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${ink}" opacity=".22"/>`;
    const ring = (x: number, y: number, rx: number, ry: number, rotate = 0) =>
        `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="none" stroke="${ink}" opacity=".21" transform="rotate(${rotate} ${x} ${y})"/>`;
    const frame = (x: number, y: number, rx: number) =>
        `<rect x="${x}" y="${y}" width="${w - 2 * x}" height="${h - 2 * y}" rx="${rx}" fill="none" stroke="${ink}" opacity=".4"/>`;
    switch (style) {
        case 'signature':
            return (
                `<path d="M${w * 0.68} 0H${w}V${h}L${w * 0.92} ${h}Z" fill="${ink}" opacity=".08"/>` +
                ring(w * 0.83, h * 0.34, w * 0.39, h * 0.14, -33)
            );
        case 'editorial':
            return rule(w * 0.07, h * 0.137, w * 0.86, 2) + rule(w * 0.07, h * 0.866, w * 0.86, 2);
        case 'cinematic':
            return (
                `<rect x="0" y="0" width="${w}" height="${h}" fill="url(#halo)" opacity=".8"/>` +
                ring(w * 0.82, h * 0.43, w * 0.42, h * 0.22, -28)
            );
        case 'midnight':
            return [0, 1, 2, 3]
                .map((i) => ring(w * 0.5, h * 0.52, w * (0.43 + i * 0.023), h * (0.32 + i * 0.028)))
                .join('');
        case 'vintage':
            return frame(w * 0.045, h * 0.04, 15) + frame(w * 0.055, h * 0.05, 10);
        case 'abstract':
            return (
                `<path d="M${w * 0.61} 0H${w}V${h * 0.62}Q${w * 0.47} ${h * 0.23} ${w * 0.61} 0Z" fill="${ink}" opacity=".08"/>` +
                ring(w, h * 0.22, w * 0.49, h * 0.42, 35)
            );
        case 'glass':
            return (
                `<rect x="${w * 0.045}" y="${h * 0.19}" width="${w * 0.91}" height="${h * 0.65}" rx="44" fill="${ink}" opacity=".055"/>` +
                ring(w * 0.5, h * 0.5, w * 0.53, h * 0.11, -22)
            );
        case 'bold':
            return rule(w * 0.043, h * 0.215, 7, h * 0.45) + rule(w * 0.072, h * 0.87, w * 0.38, 9);
        case 'mono':
            return rule(0, h * 0.158, w, 1) + rule(0, h * 0.846, w, 1) + rule(w * 0.044, 0, 1, h);
        case 'photo':
            return frame(w * 0.033, h * 0.034, 19) + rule(w * 0.07, h * 0.86, w * 0.86, 1);
        case 'duo':
            return (
                ring(w * 0.3, h * 0.46, w * 0.29, h * 0.29, -18) +
                ring(w * 0.7, h * 0.58, w * 0.29, h * 0.29, 18)
            );
        case 'framed':
            return frame(24, 24, 12);
        case 'classic':
            return ring(w * 0.92, h * 0.14, w * 0.48, h * 0.24, -20);
        default:
            return rule(w * 0.075, h * 0.19, w * 0.09, 4);
    }
}
