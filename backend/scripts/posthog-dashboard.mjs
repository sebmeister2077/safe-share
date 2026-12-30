// Creates (or updates) the "safeshare usage" dashboard in PostHog. Run it once by hand after
// setting up analytics; see docs/development.md#usage-analytics. Safe to run again: charts are
// matched by name, so edits here update the existing ones instead of duplicating them.
//
// Needs a personal API key (phx_…) with only the dashboard and insight read/write scopes. That key
// can change your PostHog account: pass it by environment variable, never commit it or put it on Fly.
import { pathToFileURL } from 'node:url';

export const DASHBOARD_NAME = 'safeshare usage';

// Every event is an hourly total, so charts sum its `count` property instead of counting events.
const total = (event, label) => ({
    kind: 'EventsNode',
    event: `safeshare_${event}`,
    name: `safeshare_${event}`,
    custom_name: label,
    math: 'sum',
    math_property: 'count',
});

const by = (...properties) =>
    properties.length === 1
        ? { breakdown: properties[0], breakdown_type: 'event' }
        : { breakdowns: properties.map((property) => ({ property, type: 'event' })) };

function chart(name, description, { series, display, breakdown, formulas, percent }) {
    return {
        name,
        description,
        query: {
            kind: 'InsightVizNode',
            source: {
                kind: 'TrendsQuery',
                series,
                interval: 'day',
                dateRange: { date_from: '-30d' },
                trendsFilter: {
                    display,
                    showLegend: true,
                    ...(formulas ? { formulaNodes: formulas } : {}),
                    ...(percent ? { aggregationAxisFormat: 'percentage' } : {}),
                },
                ...(breakdown ? { breakdownFilter: breakdown } : {}),
            },
        },
    };
}

const started = total('sends_started', 'Started');
const completed = total('sends_completed', 'Completed');
const cancelled = total('sends_cancelled', 'Cancelled');

export const CHARTS = [
    chart('Sends completed (30 days)', 'Texts and files sent.', { series: [completed], display: 'BoldNumber' }),
    chart('Connections (30 days)', 'Sockets opened. A normal transfer uses two; reloads and reconnects count again.', {
        series: [total('connections', 'Connections')],
        display: 'BoldNumber',
    }),
    chart('Connections per day', 'Sockets opened. A normal transfer uses two; reloads and reconnects count again.', {
        series: [total('connections', 'Connections')],
        display: 'ActionsLineGraph',
    }),
    chart('Rooms, joins and sends per day', 'How far people get: a room is created, a receiver joins, something is sent.', {
        series: [total('rooms_created', 'Rooms created'), total('receivers_joined', 'Receivers joined'), completed],
        display: 'ActionsLineGraph',
    }),
    chart('Texts vs files', 'Completed sends by content.', {
        series: [completed],
        display: 'ActionsBar',
        breakdown: by('content'),
    }),
    chart('Peer-to-peer vs relay', 'Completed sends by route.', {
        series: [completed],
        display: 'ActionsBar',
        breakdown: by('route'),
    }),
    chart('Content and route', 'Completed sends by content and route together. Files are always peer-to-peer.', {
        series: [completed],
        display: 'ActionsBarValue',
        breakdown: by('content', 'route'),
    }),
    chart('Encryption level share', 'Started sends by the encryption level the sender chose.', {
        series: [started],
        display: 'ActionsPie',
        breakdown: by('encryption'),
    }),
    chart('Encryption level per day', 'Started sends by the encryption level the sender chose.', {
        series: [started],
        display: 'ActionsBar',
        breakdown: by('encryption'),
    }),
    chart('Encryption level: texts vs files', 'Whether people pick a different level for files.', {
        series: [started],
        display: 'ActionsBarValue',
        breakdown: by('content', 'encryption'),
    }),
    chart('Send outcomes per day', 'Failed = started − completed − cancelled, so it also includes senders who closed the tab.', {
        series: [started, completed, cancelled],
        display: 'ActionsBar',
        formulas: [
            { formula: 'B', custom_name: 'Completed' },
            { formula: 'C', custom_name: 'Cancelled' },
            { formula: 'A-B-C', custom_name: 'Failed' },
        ],
    }),
    chart('Send success rate', 'Completed sends as a share of started sends.', {
        series: [started, completed],
        display: 'ActionsLineGraph',
        formulas: [{ formula: 'B/A*100', custom_name: 'Success rate' }],
        percent: true,
    }),
    chart('Joins: accepted vs rejected', 'Rejected joins are expired or invalid links.', {
        series: [total('receivers_joined', 'Accepted'), total('joins_rejected', 'Rejected')],
        display: 'ActionsBar',
    }),
];

async function main() {
    const key = process.env.POSTHOG_PERSONAL_API_KEY?.trim();
    const projectId = process.env.POSTHOG_PROJECT_ID?.trim();
    const host = process.env.POSTHOG_APP_HOST?.trim() || 'https://eu.posthog.com';
    if (!key?.startsWith('phx_') || !/^\d+$/.test(projectId ?? '')) {
        throw new Error('Set POSTHOG_PERSONAL_API_KEY (phx_…) and POSTHOG_PROJECT_ID (the number in your PostHog URL).');
    }

    const api = async (method, path, body) => {
        const res = await fetch(new URL(`/api/projects/${projectId}/${path}`, host), {
            method,
            headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
            body: body && JSON.stringify(body),
        });
        if (!res.ok) throw new Error(`${method} ${path} answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
        return res.json();
    };

    const findDashboard = async () => {
        const limit = 100;
        for (let offset = 0; ; offset += limit) {
            const page = await api('GET', `dashboards/?limit=${limit}&offset=${offset}`);
            const match = page.results.find((d) => d.name === DASHBOARD_NAME && !d.deleted);
            if (match || !page.next) return match;
        }
    };

    const dashboardId =
        (await findDashboard())?.id ??
        (await api('POST', 'dashboards/', { name: DASHBOARD_NAME, description: 'Hourly anonymous usage totals from the safeshare relay.' })).id;

    const { tiles = [] } = await api('GET', `dashboards/${dashboardId}/`);
    const existing = new Map(tiles.filter((t) => t.insight).map((t) => [t.insight.name, t.insight.id]));
    for (const definition of CHARTS) {
        const id = existing.get(definition.name);
        if (id) await api('PATCH', `insights/${id}/`, definition);
        else await api('POST', 'insights/', { ...definition, dashboards: [dashboardId] });
        console.log(`${id ? 'updated' : 'created'}  ${definition.name}`);
    }
    console.log(`\n${new URL(`/project/${projectId}/dashboard/${dashboardId}`, host)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((err) => {
        console.error(err.message);
        process.exitCode = 1;
    });
}
