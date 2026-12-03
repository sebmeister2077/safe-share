/** @type {import('tailwindcss').Config} */
module.exports = {
    content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
    theme: {
        extend: {
            // Every value points at a design token in src/global.css — change colours there, not here.
            colors: {
                bg: {
                    DEFAULT: 'var(--bg-base)',
                    card: 'var(--bg-card)',
                    inset: 'var(--bg-inset)',
                    raised: 'var(--bg-raised)',
                    hover: 'var(--bg-hover)',
                    subtle: 'var(--bg-subtle)',
                },
                line: {
                    DEFAULT: 'var(--border-soft)',
                    strong: 'var(--border-strong)',
                },
                fg: {
                    DEFAULT: 'var(--text-primary)',
                    secondary: 'var(--text-secondary)',
                    muted: 'var(--text-muted)',
                },
                accent: {
                    DEFAULT: 'var(--accent)',
                    hover: 'var(--accent-hover)',
                    fg: 'var(--accent-fg)',
                    text: 'var(--accent-text)',
                    soft: 'var(--accent-soft)',
                    border: 'var(--accent-border)',
                },
                success: 'var(--success)',
                info: 'var(--info)',
                warn: 'var(--warn)',
                danger: 'var(--danger)',
            },
            borderRadius: {
                sm: 'var(--radius-sm)',
                md: 'var(--radius-md)',
                lg: 'var(--radius-lg)',
            },
            fontFamily: {
                sans: ['var(--font-sans)'],
                mono: ['var(--font-mono)'],
            },
        },
    },
    plugins: [],
};
