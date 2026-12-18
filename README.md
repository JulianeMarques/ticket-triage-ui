# Ticket Triage UI

A support-ticket triage screen that runs entirely in the browser. You pick a ticket from the queue (or paste your own), the page normalizes the text, classifies it against a set of categories, validates the output against a schema, and decides a route: a real queue, a disambiguation question, or the general queue when there is no usable signal.

The interface is the point: the confidence and the margin that produced the route are on screen next to the decision, so the routing is auditable instead of a single label appearing out of nowhere.

![The triage screen in Day mode](docs/preview-day.png)

![The same screen in Night mode](docs/preview-night.png)

## What runs here

- **Real, in your browser:** the rule router, the confidence and margin arithmetic, the output schema validation, the routing decision, the Day/Night switch and the water that answers the pointer.
- **Simulated:** there is no model and no API call. The four queue tickets are written by hand, nothing is sent anywhere, and no customer data is involved.
- **Not built yet:** persistence, login, a real queue, a trained classifier and its evaluation.

## How the route is decided

1. The ticket text is normalized and each category scores points for the terms it contains. A multi-word term weighs more than a single word.
2. Confidence is each category's share of the total signal, smoothed. Margin is the distance to the runner-up.
3. A ticket is routed when confidence reaches **0.55** and the margin reaches **0.15**. Below that it is **ambiguous**: the page shows the two leading categories and the question to ask the customer.
4. With no signal at all it goes to the general queue. If the output fails the schema, the error is shown on screen and the safety route is the general queue.

## The four cases in the queue

Each case ends somewhere different, so one click shows each behavior: a routed ticket, an ambiguous one, a fallback with no signal, and an invalid output.

## Run it locally

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type check + production build into dist/
npm run preview  # serve the production build
```

## Stack

React 18, TypeScript, Vite. No UI framework and no runtime dependency beyond React: the water is a canvas, the rest is plain DOM and CSS.

## Layout

```
src/
  main.tsx        mounts the app
  App.tsx         page shell
  TriageDemo.tsx  the triage screen: queue, editor, result, pipeline trace
  triage.ts       categories, the four tickets, the rule router and its types
  Water.tsx       canvas water: caustics by day, bioluminescence by night
  style.css       the screen's styles, including both modes
  theme.css       page-level variables for the standalone build
```

## Note on the look

The direction is a nautical chart repainted for the Caribbean: midday turquoise, a sand band at the bottom edge and foam in Day; bioluminescent night in Night. The water reacts to the pointer in both modes. The demo's own labels are in English.
