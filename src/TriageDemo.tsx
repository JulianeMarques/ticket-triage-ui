import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Water } from './Water';
import { analyze, Analysis, Candidate, TICKETS, Ticket } from './triage';

type Mode = 'light' | 'dark';

function Confidence({ top, second, margin }: { top: Candidate; second?: Candidate; margin: number }) {
    const percent = Math.round(top.confidence * 1000) / 10;
    return (
        <div className="tt-confidence">
            <div className="tt-confidence-head">
                <span>Confidence</span>
                <strong>{top.confidence.toFixed(2)}</strong>
            </div>
            <div className="tt-track" role="img" aria-label={'Confidence ' + top.confidence.toFixed(2) + ' of 1'}>
                <span className="tt-fill" style={{ width: percent + '%' }} />
                <span className="tt-tick" style={{ left: '28%' }} />
                <span className="tt-tick" style={{ left: '55%' }} />
            </div>
            <p className="tt-meta">
                Margin {margin.toFixed(2)}
                {second ? ' · next: ' + second.label + ' at ' + second.confidence.toFixed(2) : ''}
            </p>
        </div>
    );
}

function Steps({ valid, routed }: { valid: boolean; routed: boolean }) {
    return (
        <ol className="tt-steps" aria-label="Pipeline">
            <li className="is-done">normalize</li>
            <li className="is-done">classify</li>
            <li className={valid ? 'is-done' : 'is-error'}>{valid ? 'validate' : 'validate failed'}</li>
            <li className={routed ? 'is-done' : 'is-soft'}>{routed ? 'route' : 'safety route'}</li>
        </ol>
    );
}

function Result({ analysis }: { analysis: Analysis }) {
    if (analysis.kind === 'routed') {
        return (
            <div className="tt-result-body">
                <div className="tt-badges">
                    <span className="tt-badge is-ok">Routed</span>
                    <span className="tt-badge is-soft">{analysis.priority}</span>
                </div>
                <h4 className="tt-cat">{analysis.top.label}</h4>
                <p className="tt-route">→ {analysis.top.queue}</p>
                <Confidence top={analysis.top} second={analysis.second} margin={analysis.margin} />
                <p className="tt-signals-label">Signals that decided</p>
                <ul className="tt-signals">
                    {analysis.top.matches.slice(0, 5).map((term) => <li key={term}>{term}</li>)}
                </ul>
                <Steps valid routed />
            </div>
        );
    }
    if (analysis.kind === 'ambiguous') {
        return (
            <div className="tt-result-body">
                <div className="tt-badges">
                    <span className="tt-badge is-warn">Ambiguous</span>
                    <span className="tt-badge is-soft">{analysis.priority}</span>
                </div>
                <h4 className="tt-cat">{analysis.top.label} or {analysis.second.label.toLowerCase()}</h4>
                <p className="tt-route">→ Human review · no queue assigned yet</p>
                <div className="tt-pair">
                    <div className="tt-pair-row">
                        <span>{analysis.top.label}</span>
                        <span className="tt-pair-bar"><span style={{ width: analysis.top.confidence * 100 + '%' }} /></span>
                        <strong>{analysis.top.confidence.toFixed(2)}</strong>
                    </div>
                    <div className="tt-pair-row">
                        <span>{analysis.second.label}</span>
                        <span className="tt-pair-bar"><span style={{ width: analysis.second.confidence * 100 + '%' }} /></span>
                        <strong>{analysis.second.confidence.toFixed(2)}</strong>
                    </div>
                </div>
                <p className="tt-meta">Gap {analysis.margin.toFixed(2)}, under the 0.15 margin a route needs.</p>
                <p className="tt-question"><span>Ask the customer</span>{analysis.question}</p>
                <Steps valid routed={false} />
            </div>
        );
    }
    if (analysis.kind === 'fallback') {
        return (
            <div className="tt-result-body">
                <div className="tt-badges">
                    <span className="tt-badge is-soft">Fallback</span>
                    <span className="tt-badge is-soft">{analysis.priority}</span>
                </div>
                <h4 className="tt-cat">General queue</h4>
                <p className="tt-route">→ Support · triage desk</p>
                <p className="tt-body">No category reached the 0.28 floor, so the router does not guess. A person reads it next.</p>
                <Steps valid routed={false} />
            </div>
        );
    }
    const fields = analysis.issues.length;
    return (
        <div className="tt-result-body">
            <div className="tt-badges">
                <span className="tt-badge is-danger">Invalid output</span>
            </div>
            <h4 className="tt-cat">Schema validation failed</h4>
            <p className="tt-route">→ Safety route · general queue</p>
            <p className="tt-body">
                The classifier answered with {fields} {fields === 1 ? 'field that breaks' : 'fields that break'} the output schema, so the router refuses it instead of guessing.
            </p>
            <ul className="tt-issues">
                {analysis.issues.map((issue) => (
                    <li key={issue.path + ':' + issue.message}>
                        <code>{issue.path}</code>{issue.message}
                    </li>
                ))}
            </ul>
            <pre className="tt-code">{analysis.raw}</pre>
            <Steps valid={false} routed={false} />
        </div>
    );
}

export function TriageDemo() {
    const [mode, setMode] = useState<Mode>('light');
    const [activeId, setActiveId] = useState<string>(TICKETS[0].id);
    const [draft, setDraft] = useState<string>(TICKETS[0].body);
    const [analysis, setAnalysis] = useState<Analysis | null>(() => analyze(TICKETS[0].body));
    const [busy, setBusy] = useState(false);
    const timer = useRef<number | null>(null);

    const run = useCallback((text: string) => {
        setBusy(true);
        if (timer.current) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
            setAnalysis(analyze(text));
            setBusy(false);
        }, 420);
    }, []);

    useEffect(() => {
        return () => {
            if (timer.current) window.clearTimeout(timer.current);
        };
    }, []);

    const stats = useMemo(() => {
        const results = TICKETS.map((ticket) => analyze(ticket.body));
        return {
            total: TICKETS.length,
            routed: results.filter((result) => result.kind === 'routed').length,
            review: results.filter((result) => result.kind === 'ambiguous' || result.kind === 'fallback').length,
            invalid: results.filter((result) => result.kind === 'invalid').length,
        };
    }, []);

    const select = (ticket: Ticket) => {
        setActiveId(ticket.id);
        setDraft(ticket.body);
        setAnalysis(null);
        run(ticket.body);
    };

    const active = TICKETS.find((ticket) => ticket.id === activeId) || TICKETS[0];

    return (
        <div className={mode === 'dark' ? 'tt-app is-night' : 'tt-app'}>
            <Water mode={mode} />
            <div className="tt-ui">
                <header className="tt-bar">
                    <div className="tt-brand">
                        <span className="tt-logo" aria-hidden="true">◈</span>
                        <span className="tt-name">Triage</span>
                        <span className="tt-chip">demo</span>
                    </div>
                    <div className="tt-actions">
                        <span className="tt-pipeline">normalize → classify → validate → route</span>
                        <div className="tt-toggle" role="group" aria-label="Color mode">
                            <button type="button" aria-pressed={mode === 'light'} onClick={() => setMode('light')}>Day</button>
                            <button type="button" aria-pressed={mode === 'dark'} onClick={() => setMode('dark')}>Night</button>
                        </div>
                    </div>
                </header>

                <div className="tt-grid">
                    <aside className="tt-queue">
                        <div className="tt-queue-head">
                            <span>Queue</span>
                            <span className="tt-count">{TICKETS.length} cases</span>
                        </div>
                        <ul className="tt-list">
                            {TICKETS.map((ticket) => (
                                <li key={ticket.id}>
                                    <button
                                        type="button"
                                        className={ticket.id === activeId ? 'tt-item is-active' : 'tt-item'}
                                        aria-pressed={ticket.id === activeId}
                                        onClick={() => select(ticket)}
                                    >
                                        <span className="tt-subject">{ticket.subject}</span>
                                        <span className="tt-item-meta">{ticket.id} · {ticket.channel} · {ticket.age}</span>
                                        <span className={'tt-tag is-' + ticket.expect}>{ticket.expectLabel}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                        <p className="tt-queue-foot">Synthetic tickets. No customer data.</p>
                    </aside>

                    <section className="tt-panel" aria-live="polite">
                        <div className="tt-ticket">
                            <div className="tt-ticket-head">
                                <div>
                                    <p className="tt-kicker">Ticket {active.id} · {active.channel} · {active.age}</p>
                                    <h3 className="tt-title">{active.subject}</h3>
                                </div>
                                <span className="tt-from">{active.from}</span>
                            </div>
                            <label className="tt-label" htmlFor="tt-message">Message</label>
                            <textarea
                                id="tt-message"
                                className="tt-textarea"
                                value={draft}
                                rows={4}
                                spellCheck={false}
                                placeholder="Paste a ticket here and analyse it."
                                onChange={(event) => setDraft(event.target.value)}
                            />
                            <div className="tt-row">
                                <button type="button" className="tt-analyze" onClick={() => run(draft)} disabled={busy}>
                                    {busy ? 'Analysing…' : 'Analyse ticket'}
                                </button>
                                <span className="tt-hint">Rule router, runs in this page</span>
                            </div>
                        </div>

                        <div className={busy ? 'tt-result is-busy' : 'tt-result'}>
                            {busy || !analysis ? (
                                <div className="tt-skeleton" aria-hidden="true">
                                    <span /><span /><span />
                                </div>
                            ) : (
                                <Result analysis={analysis} />
                            )}
                        </div>
                    </section>
                </div>

                <footer className="tt-tide">
                    <span>Synthetic demo · rule router v0.2</span>
                    <span>
                        {stats.total} cases · {stats.routed} routed · {stats.review} for review · {stats.invalid} failed validation
                    </span>
                </footer>
            </div>
        </div>
    );
}
