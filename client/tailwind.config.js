/** @type {import('tailwindcss').Config} */
module.exports = {
    content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
    theme: {
        extend: {
            colors: {
                // App palette — keep these in sync with the CSS variables in global.css.
                bg: {
                    DEFAULT: '#0a0e1a',
                    raised: '#111728',
                    card: '#161e33',
                },
                accent: {
                    DEFAULT: '#7c5cff',
                    hover: '#6a48ff',
                    soft: 'rgba(124, 92, 255, 0.18)',
                },
                teal: {
                    DEFAULT: '#22d3ee',
                },
                success: '#34d399',
                warn: '#fbbf24',
                danger: '#f87171',
            },
            fontFamily: {
                sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
                mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
            },
            boxShadow: {
                glow: '0 0 0 1px rgba(124, 92, 255, 0.35), 0 8px 32px -8px rgba(124, 92, 255, 0.45)',
            },
        },
    },
    plugins: [],
};
