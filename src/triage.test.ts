import { describe, expect, it } from 'vitest';
import { analyze, CATEGORIES, classify, normalize, TICKETS, validateClassifierOutput } from './triage';

const priorityOf = (text: string) => {
    const analysis = analyze(text);
    return 'priority' in analysis ? analysis.priority : undefined;
};

describe('normalize', () => {
    it('turns the apostrophe a phone keyboard writes into a straight one', () => {
        expect(normalize('I can\u2019t')).toBe("i can't");
        expect(normalize('it doesn\u2019t work')).toBe("it doesn't work");
    });

    it('turns curly quotes, dashes, non-breaking spaces and zero-width characters into plain text', () => {
        expect(normalize('\u201CRefund\u201D\u00A0please \u2014 now')).toBe('"refund" please - now');
        expect(normalize('a\u200Bb\uFEFFc')).toBe('abc');
    });

    it('collapses whitespace, trims and lowercases', () => {
        expect(normalize('  Charged \n\n  TWICE ')).toBe('charged twice');
    });

    it('keeps an accented word intact', () => {
        expect(normalize('Não consigo')).toBe('não consigo');
    });
});

describe('the four cases in the queue', () => {
    for (const ticket of TICKETS) {
        it(ticket.id + ' ends in ' + ticket.expect, () => {
            expect(analyze(ticket.body).kind).toBe(ticket.expect);
        });
    }
});

describe('a phone keyboard does not push a ticket into the fallback', () => {
    it('routes "doesn\u2019t work" written with the curly apostrophe', () => {
        const analysis = analyze('It doesn\u2019t work when I try to upload a photo from my phone.');
        expect(analysis.kind).toBe('routed');
        if (analysis.kind === 'routed') expect(analysis.top.id).toBe('bug');
    });

    it('gives the same answer with the straight apostrophe', () => {
        const curly = analyze('It doesn\u2019t work when I upload a photo.');
        const straight = analyze("It doesn't work when I upload a photo.");
        expect(curly.kind).toBe(straight.kind);
    });
});

describe('priority', () => {
    it('does not read "download" as the urgent word "down"', () => {
        const analysis = analyze('I need to download the invoice for last month, where is it?');
        expect(analysis.kind).toBe('routed');
        if (analysis.kind === 'routed') {
            expect(analysis.top.id).toBe('billing');
            expect(analysis.priority).toBe('P2');
        }
    });

    it('does not read "downgrade" as the urgent word "down"', () => {
        const analysis = analyze('I want to downgrade my plan to the basic one next month.');
        expect(analysis.kind).toBe('routed');
        if (analysis.kind === 'routed') {
            expect(analysis.top.id).toBe('cancel');
            expect(analysis.priority).toBe('P3');
        }
    });

    it('still escalates the word "down" on its own', () => {
        expect(priorityOf('The site is down and everything is blocked.')).toBe('P1');
    });

    it('does not read "500" inside a longer number, but still catches the real one', () => {
        expect(analyze('Reference 1500, please take a look.').kind).toBe('fallback');
        expect(analyze('I get error 500 every time I open the app.').kind).toBe('routed');
    });
});

describe('the output schema is real', () => {
    it('accepts the payload the classifier returns for a routed ticket', () => {
        expect(validateClassifierOutput(classify(TICKETS[0].body))).toEqual([]);
    });

    it('accepts the no-signal payload', () => {
        expect(validateClassifierOutput(classify(TICKETS[2].body))).toEqual([]);
    });

    it('rejects a category outside the enum', () => {
        const issues = validateClassifierOutput({ category: 'refunds', team: 'Payments', confidence: 0.8, reason: 'x' });
        expect(issues.map((issue) => issue.path)).toEqual(['$.category']);
    });

    it('rejects a confidence above 1', () => {
        const issues = validateClassifierOutput({ category: 'billing', team: 'Payments', confidence: 1.4, reason: 'x' });
        expect(issues.map((issue) => issue.path)).toEqual(['$.confidence']);
    });

    it('rejects an empty team, an empty reason and a missing field', () => {
        expect(validateClassifierOutput({ category: 'billing', team: '', confidence: 0.8, reason: 'x' })[0].path).toBe('$.team');
        expect(validateClassifierOutput({ category: 'billing', team: 'Payments', confidence: 0.8, reason: '' })[0].path).toBe('$.reason');
        expect(validateClassifierOutput({ category: 'billing', team: 'Payments' }).map((issue) => issue.path)).toEqual(['$.confidence', '$.reason']);
    });

    it('rejects an extra field', () => {
        const issues = validateClassifierOutput({ category: 'billing', team: 'Payments', confidence: 0.8, reason: 'x', note: 'y' });
        expect(issues.map((issue) => issue.path)).toEqual(['$.note']);
    });

    it('rejects a payload that is not an object', () => {
        expect(validateClassifierOutput('routed').map((issue) => issue.path)).toEqual(['$']);
    });

    it('rejects the empty ticket with every broken field reported, not a length check', () => {
        const analysis = analyze('');
        expect(analysis.kind).toBe('invalid');
        if (analysis.kind === 'invalid') {
            expect(analysis.issues.map((issue) => issue.path)).toEqual(['$.category', '$.team', '$.confidence', '$.reason']);
            expect(JSON.parse(analysis.raw)).toMatchObject({ category: 'refunds', confidence: 1.4 });
        }
    });

    it('leaves a short but real ticket to the router instead of calling it invalid', () => {
        expect(analyze('oi').kind).toBe('fallback');
    });

    it('only lets a valid payload reach the router', () => {
        for (const ticket of TICKETS) {
            const analysis = analyze(ticket.body);
            if (analysis.kind !== 'invalid') expect(validateClassifierOutput(classify(ticket.body))).toEqual([]);
        }
    });
});

describe('what the routed result shows', () => {
    it('hides a runner-up that matched nothing', () => {
        const analysis = analyze('I was charged twice on my card.');
        expect(analysis.kind).toBe('routed');
        if (analysis.kind === 'routed') expect(analysis.second).toBeUndefined();
    });

    it('shows the runner-up when it has signal of its own', () => {
        const analysis = analyze('I was charged twice on my card and I also want a refund.');
        expect(analysis.kind).toBe('routed');
        if (analysis.kind === 'routed') expect(analysis.second?.matches.length).toBeGreaterThan(0);
    });

    it('keeps confidence and margin inside 0..1', () => {
        for (const ticket of TICKETS) {
            const analysis = analyze(ticket.body);
            if (analysis.kind === 'routed' || analysis.kind === 'ambiguous') {
                expect(analysis.top.confidence).toBeGreaterThan(0);
                expect(analysis.top.confidence).toBeLessThanOrEqual(1);
                expect(analysis.margin).toBeGreaterThanOrEqual(0);
            }
        }
    });
});

describe('queues', () => {
    it('are not tied to a country by default', () => {
        expect(CATEGORIES.map((category) => category.queue)).toEqual([
            'Payments',
            'Accounts · tier 1',
            'Logistics',
            'Retention',
            'Engineering · on call',
            'Support · L1',
        ]);
    });
});
