# Ticket Triage UI

A support-ticket triage screen that runs entirely in the browser. You pick a ticket from the queue (or paste your own), the page normalizes the text, classifies it against a set of categories, validates the classifier's output against a schema, and decides a route: a real queue, a disambiguation question, or the general queue when there is no usable signal.

The interface is the point: the confidence and the margin that produced the route are on screen next to the decision, so the routing is auditable instead of a single label appearing out of nowhere.

![The triage screen in Day mode](docs/preview-day.png)

![The same screen in Night mode](docs/preview-night.png)

## What runs here

- **Real, in your browser:** the text normalization, the rule router, the confidence and margin arithmetic, the output schema validation (`src/schema.ts`) and the priority, all covered by tests (`npm test`). The Day/Night switch and the water that answers the pointer run in the page and are not tested.
- **Simulated:** there is no model and no API call. The four queue tickets are written by hand, nothing is sent anywhere, and no customer data is involved.
- **Simulated on purpose:** the fourth case hands the validator a deliberately malformed classifier payload (a category outside the enum, a confidence of 1.4, an empty team and an empty reason) so the rejection and the safety route are visible. The validator is the real one; only that payload is staged.
- **Not built yet:** persistence, login, a real queue, a trained classifier and its evaluation.

## How the route is decided

1. **Normalize.** The text a phone keyboard actually sends is turned into plain text: curly apostrophes and quotes become straight ones, dashes become hyphens, non-breaking and zero-width characters are dropped, whitespace collapses, everything is lowercased. Without this, "doesn’t work" from a phone never matches the signal "doesn't work".
2. **Classify.** Each category scores points for the terms it contains. A multi-word term weighs 1.5, a single word 1. Terms match whole words only, so "down" does not fire inside "download" or "downgrade", and "500" does not fire inside "1500". The classifier answers with `{category, team, confidence, reason}`.
3. **Validate.** That payload is checked against the output schema before anything is routed: `category` must be one of the six ids or `null` (no signal), `team` a non-empty string or `null`, `confidence` a number from 0 to 1, `reason` a non-empty string, and no extra fields. Every problem is reported with its path (`$.confidence`) and shown on screen.
4. **Route.** Confidence is each category's share of the total signal, smoothed. Margin is the distance to the runner-up. A ticket is routed when confidence reaches **0.55** and the margin reaches **0.15**. Below that it is **ambiguous**: the page shows the two leading categories and the question to ask the customer. With no signal at all it goes to the general queue. If the payload fails the schema, the router refuses it and the safety route is the general queue.

Priority is P1 when the ticket says "urgent", "asap", "down", "outage", "blocked", "immediately" or "right now" as a whole word, P2 for a bug, billing or access ticket, P3 otherwise.

## The four cases in the queue

Each case ends somewhere different, so one click shows each behavior: a routed ticket, an ambiguous one, a fallback with no signal, and an invalid output.

| Case | What it shows |
|---|---|
| #4821 | Routed to Payments with the signals that decided |
| #4822 | Ambiguous between two categories, with the question to ask |
| #4823 | Fallback: no signal reached the 0.28 floor |
| #4824 | Invalid output: the payload breaks the schema and the router refuses it |

![The invalid output state, with every schema problem listed](docs/preview-invalid.png)

## Run it locally

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # the test suite
npm run build    # type check + production build into dist/
npm run preview  # serve the production build
```

## Tests

`npm test` runs the suite with Vitest (dev dependency only, nothing ships in the build):

- the four queue cases end in the route their `expect` field promises;
- the curly apostrophe a phone writes routes the same as a straight one;
- "download" and "downgrade" are not read as the urgent word "down", and a real "down" still escalates to P1;
- the schema accepts the payloads the classifier really produces and rejects a category outside the enum, a confidence above 1, an empty team, an empty reason, a missing field, an extra field and a non-object;
- a ticket with text but no signal is a valid fallback, not an invalid output, and an empty ticket fails validation with every broken field listed;
- a runner-up with no signal of its own is not shown next to the winner.

## Queues and region

Queue names are country-neutral by default. `QUEUE_REGION` in `src/triage.ts` adds a region tag back to the three regional queues: set it to `'BR'` and they read `Payments · BR`, `Logistics · BR`, `Retention · BR`.

## Stack

React 18, TypeScript, Vite. No UI framework and no runtime dependency beyond React: the water is a canvas, the schema validator is a small JSON Schema subset written for this project, and the rest is plain DOM and CSS.

## Layout

```
src/
  main.tsx        mounts the app
  App.tsx         page shell
  TriageDemo.tsx  the triage screen: queue, editor, result, pipeline trace
  triage.ts       categories, normalization, the rule router, the output schema and the four tickets
  schema.ts       a small JSON Schema subset: type, enum, minLength, minimum, maximum, required, properties, items
  Water.tsx       canvas water: caustics by day, bioluminescence by night
  style.css       the screen's styles, including both modes
  theme.css       page-level variables for the standalone build
  *.test.ts       the suite
```

## Note on the look

The direction is a nautical chart repainted for the Caribbean: midday turquoise, a sand band at the bottom edge and foam in Day; bioluminescent night in Night. The water reacts to the pointer in both modes. The demo's own labels are in English.

## License

MIT. See [LICENSE](LICENSE).
