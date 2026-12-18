import { validate } from './schema';
import type { Schema, ValidationIssue } from './schema';

export type CategoryId = 'billing' | 'access' | 'delivery' | 'cancel' | 'bug' | 'howto';

export type Category = { id: CategoryId; label: string; team: string; queue: string };

/**
 * Region tag appended to a queue name. Empty keeps the demo country-neutral;
 * set it to 'BR' and the queues read 'Payments · BR', 'Logistics · BR', 'Retention · BR'.
 */
export const QUEUE_REGION = '';

const queueName = (base: string): string => (QUEUE_REGION ? base + ' · ' + QUEUE_REGION : base);

export const CATEGORIES: Category[] = [
    { id: 'billing', label: 'Billing & payments', team: 'Payments', queue: queueName('Payments') },
    { id: 'access', label: 'Account access', team: 'Accounts', queue: 'Accounts · tier 1' },
    { id: 'delivery', label: 'Delivery & logistics', team: 'Logistics', queue: queueName('Logistics') },
    { id: 'cancel', label: 'Cancellation & refund', team: 'Retention', queue: queueName('Retention') },
    { id: 'bug', label: 'Product bug', team: 'Engineering', queue: 'Engineering · on call' },
    { id: 'howto', label: 'How-to & product questions', team: 'Support L1', queue: 'Support · L1' },
];

export const CATEGORY_IDS: CategoryId[] = CATEGORIES.map((category) => category.id);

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

const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;
const TYPOGRAPHIC_APOSTROPHE = /[\u2018\u2019\u201B\u02BC\uFF07]/g;
const TYPOGRAPHIC_QUOTE = /[\u201C\u201D\u201F\uFF02]/g;
const TYPOGRAPHIC_DASH = /[\u2010-\u2015\u2212]/g;
const WIDE_SPACE = /[\u00A0\u2007\u2009\u202F]/g;

/**
 * Turns what a phone keyboard actually sends into the text the rules expect:
 * curly apostrophes and quotes become straight ones, dashes become hyphens,
 * non-breaking and zero-width characters go away, whitespace collapses and the
 * result is lowercased.
 */
export function normalize(text: string): string {
    return text
        .normalize('NFC')
        .replace(ZERO_WIDTH, '')
        .replace(TYPOGRAPHIC_APOSTROPHE, "'")
        .replace(TYPOGRAPHIC_QUOTE, '"')
        .replace(TYPOGRAPHIC_DASH, '-')
        .replace(WIDE_SPACE, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Whole-term match: the term has to sit between non-alphanumeric characters, so
 * "down" does not fire inside "download" and "500" does not fire inside "1500".
 */
function findMatches(text: string, terms: string[]): string[] {
    const found: string[] = [];
    for (const term of terms) {
        const needle = normalize(term);
        if (!needle) continue;
        const pattern = new RegExp('(^|[^\\p{L}\\p{N}])' + escapeRegExp(needle) + '($|[^\\p{L}\\p{N}])', 'iu');
        if (pattern.test(text)) found.push(term);
    }
    return found;
}

function priorityFor(text: string, category?: CategoryId): string {
    if (findMatches(text, URGENT).length > 0) return 'P1';
    if (category === 'bug' || category === 'billing' || category === 'access') return 'P2';
    return 'P3';
}

export type Candidate = { id: CategoryId; label: string; team: string; queue: string; confidence: number; matches: string[] };

/** The shape the classifier is supposed to answer with. `category: null` means "no signal". */
export type ClassifierPayload = {
    category: CategoryId | null;
    team: string | null;
    confidence: number;
    reason: string;
};

export const CLASSIFIER_OUTPUT_SCHEMA: Schema = {
    type: 'object',
    required: ['category', 'team', 'confidence', 'reason'],
    additionalProperties: false,
    properties: {
        category: { type: ['string', 'null'], enum: [...CATEGORY_IDS, null] },
        team: { type: ['string', 'null'], minLength: 1 },
        confidence: { type: 'number', minimum: 0, maximum: 1 },
        reason: { type: 'string', minLength: 1 },
    },
};

export function validateClassifierOutput(payload: unknown): ValidationIssue[] {
    return validate(payload, CLASSIFIER_OUTPUT_SCHEMA);
}

type Scored = { category: Category; matches: string[]; score: number };

type ScoredText = { candidates: Candidate[]; total: number };

function scoreText(text: string): ScoredText {
    const scored: Scored[] = CATEGORIES.map((category) => {
        const matches = findMatches(text, SIGNALS[category.id]);
        const score = matches.reduce((sum, term) => sum + (term.includes(' ') ? 1.5 : 1), 0);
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

    return { candidates, total };
}

type Classification = { payload: unknown; candidates: Candidate[]; total: number };

function round3(value: number): number {
    return Math.round(value * 1000) / 1000;
}

function classifyText(text: string): Classification {
    if (!text) {
        // Nothing to classify. The stub stands in for a model that answers a ticket
        // with no text with a broken payload: a category outside the enum, an empty
        // team, a confidence above 1 and an empty reason. Validation is what catches it.
        return {
            payload: { category: 'refunds', team: '', confidence: 1.4, reason: '' },
            candidates: [],
            total: 0,
        };
    }

    const { candidates, total } = scoreText(text);
    if (total === 0) {
        return {
            payload: { category: null, team: null, confidence: 0, reason: 'no signal term matched any category' },
            candidates,
            total,
        };
    }

    const top = candidates[0];
    return {
        payload: {
            category: top.id,
            team: top.team,
            confidence: round3(top.confidence),
            reason: 'matched ' + top.matches.length + (top.matches.length === 1 ? ' signal: ' : ' signals: ') + top.matches.join(', '),
        },
        candidates,
        total,
    };
}

/** The raw payload for a ticket, unvalidated: what the classifier hands to the pipeline. */
export function classify(text: string): unknown {
    return classifyText(normalize(text)).payload;
}

export type Analysis =
    | { kind: 'routed'; top: Candidate; second?: Candidate; margin: number; priority: string }
    | { kind: 'ambiguous'; top: Candidate; second: Candidate; margin: number; question: string; priority: string }
    | { kind: 'fallback'; priority: string }
    | { kind: 'invalid'; issues: ValidationIssue[]; raw: string };

export function analyze(text: string): Analysis {
    const clean = normalize(text);
    const { payload, candidates, total } = classifyText(clean);

    const issues = validateClassifierOutput(payload);
    if (issues.length > 0) {
        return { kind: 'invalid', issues, raw: JSON.stringify(payload, null, 2) };
    }

    if (total === 0) return { kind: 'fallback', priority: priorityFor(clean) };

    const top = candidates[0];
    const runnerUp = candidates[1];
    const margin = top.confidence - runnerUp.confidence;
    const priority = priorityFor(clean, top.id);

    if (top.confidence >= ROUTE_CONFIDENCE && margin >= ROUTE_MARGIN) {
        // A runner-up with no signal of its own is not worth showing next to the winner.
        return { kind: 'routed', top, second: runnerUp.matches.length > 0 ? runnerUp : undefined, margin, priority };
    }

    if (top.confidence >= FLOOR) {
        return {
            kind: 'ambiguous',
            top,
            second: runnerUp,
            margin,
            priority,
            question: 'Is this about ' + runnerUp.label.toLowerCase() + ' or ' + top.label.toLowerCase() + '?',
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
