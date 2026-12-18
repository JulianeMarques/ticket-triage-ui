export type CategoryId = 'billing' | 'access' | 'delivery' | 'cancel' | 'bug' | 'howto';

export type Category = { id: CategoryId; label: string; team: string; queue: string };

export const CATEGORIES: Category[] = [
    { id: 'billing', label: 'Billing & payments', team: 'Payments', queue: 'Payments · BR' },
    { id: 'access', label: 'Account access', team: 'Accounts', queue: 'Accounts · tier 1' },
    { id: 'delivery', label: 'Delivery & logistics', team: 'Logistics', queue: 'Logistics · BR' },
    { id: 'cancel', label: 'Cancellation & refund', team: 'Retention', queue: 'Retention · BR' },
    { id: 'bug', label: 'Product bug', team: 'Engineering', queue: 'Engineering · on call' },
    { id: 'howto', label: 'How-to & product questions', team: 'Support L1', queue: 'Support · L1' },
];

const SIGNALS: Record<CategoryId, string[]> = {
    billing: ['charged', 'charge', 'invoice', 'receipt', 'card', 'pix', 'boleto', 'payment', 'paid', 'billing', 'order'],
    access: ['log in', 'login', 'sign in', 'password', '2fa', 'verification code', 'locked out', 'reset', 'access'],
    delivery: ['delivery', 'delivered', 'package', 'tracking', 'shipping', 'courier', 'arrived', 'address', 'late'],
    cancel: ['cancel', 'cancellation', 'refund', 'unsubscribe', 'subscription', 'money back', 'downgrade'],
    bug: ['error', 'bug', 'crash', 'crashes', 'broken', "doesn't work", 'does not work', '500', 'freeze', 'blank screen'],
    howto: ['how do i', 'how to', 'tutorial', 'guide', 'documentation', 'where can i', 'set up', 'integrate'],
};

const URGENT = ['urgent', 'asap', 'down', 'outage', 'blocked', 'immediately', 'right now'];

const ALPHA = 0.05;
const ROUTE_CONFIDENCE = 0.55;
const ROUTE_MARGIN = 0.15;
const FLOOR = 0.28;

export type Candidate = { id: CategoryId; label: string; team: string; queue: string; confidence: number; matches: string[] };

export type Analysis =
    | { kind: 'routed'; top: Candidate; second?: Candidate; margin: number; priority: string }
    | { kind: 'ambiguous'; top: Candidate; second: Candidate; margin: number; question: string; priority: string }
    | { kind: 'fallback'; priority: string }
    | { kind: 'invalid'; message: string; raw: string };

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findMatches(text: string, terms: string[]): string[] {
    const found: string[] = [];
    for (const term of terms) {
        const pattern = new RegExp('(^|[^\\p{L}])' + escapeRegExp(term) + '($|[^\\p{L}])', 'iu');
        if (pattern.test(text)) found.push(term);
    }
    return found;
}

function priorityFor(text: string, category?: CategoryId): string {
    const lower = text.toLowerCase();
    if (URGENT.some((word) => lower.includes(word))) return 'P1';
    if (category === 'bug' || category === 'billing' || category === 'access') return 'P2';
    return 'P3';
}

export function analyze(text: string): Analysis {
    const clean = text.trim();
    if (clean.length < 12) {
        return {
            kind: 'invalid',
            message: 'category: expected a string, received null. The classifier returned no category for a ticket with no text.',
            raw: '{\n  "category": null,\n  "team": null,\n  "confidence": 0,\n  "reason": ""\n}',
        };
    }

    const scored = CATEGORIES.map((category) => {
        const matches = findMatches(clean, SIGNALS[category.id]);
        const score = matches.reduce((total, term) => total + (term.includes(' ') ? 1.5 : 1), 0);
        return { category, matches, score };
    });

    const total = scored.reduce((sum, row) => sum + row.score, 0);
    const denominator = total + ALPHA * CATEGORIES.length;

    const candidates: Candidate[] = scored
        .map((row) => ({
            id: row.category.id,
            label: row.category.label,
            team: row.category.team,
            queue: row.category.queue,
            confidence: (row.score + ALPHA) / denominator,
            matches: row.matches,
        }))
        .sort((a, b) => b.confidence - a.confidence);

    if (total === 0) return { kind: 'fallback', priority: 'P3' };

    const top = candidates[0];
    const second = candidates[1];
    const margin = top.confidence - second.confidence;
    const priority = priorityFor(clean, top.id);

    if (top.confidence >= ROUTE_CONFIDENCE && margin >= ROUTE_MARGIN) {
        return { kind: 'routed', top, second, margin, priority };
    }
    if (top.confidence >= FLOOR) {
        return {
            kind: 'ambiguous',
            top,
            second,
            margin,
            priority,
            question: 'Is this about ' + second.label.toLowerCase() + ' or ' + top.label.toLowerCase() + '?',
        };
    }
    return { kind: 'fallback', priority };
}

export type Ticket = {
    id: string;
    channel: string;
    age: string;
    subject: string;
    from: string;
    body: string;
    expect: 'routed' | 'ambiguous' | 'fallback' | 'invalid';
    expectLabel: string;
};

export const TICKETS: Ticket[] = [
    {
        id: '#4821',
        channel: 'Email',
        age: '6 min',
        subject: 'Charged twice for order A-2841',
        from: 'Marina L.',
        body: 'I was charged twice for the same order and the second charge is still pending on my card. Order #A-2841, paid by card on Monday.',
        expect: 'routed',
        expectLabel: 'Routed',
    },
    {
        id: '#4822',
        channel: 'Chat',
        age: '11 min',
        subject: "Can't log in, and I want to cancel",
        from: 'Diego R.',
        body: "I can't log in to my account and I'd like to cancel the subscription before the next charge.",
        expect: 'ambiguous',
        expectLabel: 'Ambiguous',
    },
    {
        id: '#4823',
        channel: 'Form',
        age: '18 min',
        subject: 'Question about something',
        from: 'Ana P.',
        body: 'Hello, I have a question about something. Can someone help me?',
        expect: 'fallback',
        expectLabel: 'Fallback',
    },
    {
        id: '#4824',
        channel: 'Email',
        age: '24 min',
        subject: 'Screenshot only, no text',
        from: 'Bruno S.',
        body: '',
        expect: 'invalid',
        expectLabel: 'Invalid output',
    },
];
