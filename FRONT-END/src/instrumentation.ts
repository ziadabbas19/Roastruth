export async function register() {
    if (process.env.NEXT_RUNTIME === 'nodejs') {
        const { resolve } = await import('node:path');
        // libvips initializes Fontconfig once, so provision this before any image is rendered.
        process.env.FONTCONFIG_FILE = resolve(process.cwd(), 'public/card-fonts/fonts.conf');
    }
}
