# Task Board Portfolio: Library Choices

Dec 7, 2026 · @Kevin

Use libraries for the transport and the plumbing; build the parts you want to be judged on yourself. On a real-time project reviewers judge what happens when two people move the same card, when a request fails and when the connection drops, so that is where your own code should be.

## Use these

These are the professional standard; nobody expects you to rebuild them.

| Area | Library | Why |
| --- | --- | --- |
| Frontend core | React + TypeScript + Vite | The expected baseline |
| Frontend core | TanStack Query | Server state, plus `onMutate` and rollback as the base for optimistic updates |
| Frontend core | Zod | One schema per event and per mutation, shared between frontend and backend |
| Frontend core | Tailwind CSS | Styling |
| Drag and drop | dnd-kit | Pointer, touch and keyboard dragging with screen-reader announcements; rebuilding that is weeks of work |
| Backend | Fastify + pg | Already there: `apps/api/src/projects/task-board` |
| Backend | @fastify/websocket (or Server-Sent Events) | Live updates; SSE is enough if clients only send through normal requests |
| Backend | Postgres LISTEN/NOTIFY | Fans changes out to every connected client without adding a message broker |
| Quality | Vitest + React Testing Library | Tests for the reducers: applying, reordering and rolling back events |
| Quality | Playwright | Two browser contexts on one board; the only honest test of collaboration |
| Accessibility | React Aria or Headless UI | Accessible dialog for the task detail and menus for assignee and priority |

The API is read-only today. The board needs write endpoints (move, create, edit, comment) and a live channel; add them to the existing route group.

## Build these yourself

This is your showcase.

- **The board UI**: columns, cards, the drop indicator, WIP-limit warnings and the task detail dialog
- **Optimistic updates**: the card moves at once, the request follows, and a failed request moves it back with a visible reason
- **Ordering**: how a card's position is stored and changed without renumbering the whole column (fractional positions or a server-side reorder), and what happens when two moves collide
- **Conflict handling**: a version number per task, a rejected stale write and a clear rule for who wins; say in the README which rule you chose and why
- **The live channel**: reconnect with backoff, catching up on missed events after a reconnect, and ignoring the echo of your own changes
- **Connection status**: online, reconnecting and offline, with queued changes sent when the connection returns
- **Multiple users**: a user switcher over `/users`, presence (who is on the board) and who is dragging which card
- **Keyboard use**: move a card between columns without a mouse
- **Performance work**: only the two affected columns re-render on a move; a board with hundreds of cards stays smooth

## Avoid or use with care

| Library | Risk | Advice |
| --- | --- | --- |
| Liveblocks, PartyKit, Firebase, Supabase Realtime | They are the collaboration layer you want to show | Fine for a product; here the sync logic is the project |
| Yjs, Automerge | CRDTs solve text merging; a kanban board does not need them | Versioned writes with last-write-wins per field are easier to explain and enough |
| Socket.IO | Hides reconnection and delivery, the interesting parts | Plain WebSocket or SSE with your own small protocol |
| react-beautiful-dnd | No longer maintained | dnd-kit, or Pragmatic drag and drop |
| Ready-made kanban components | They build your whole showcase for you | Do not use them |
| Redux | Overkill here | TanStack Query cache plus a reducer for incoming events |
| Anything you can't explain | Every dependency is an interview question | Only add what you can justify |

## Optional, only if justified

- **TanStack Virtual**: when a column holds hundreds of cards. Combining it with drag and drop is tricky; measure first.
- **Framer Motion or the View Transitions API**: cards that slide into place when another user moves them make the live updates visible; keep it subtle.
- **Redis pub/sub**: only if the API runs as more than one instance. With a single instance LISTEN/NOTIFY is simpler.
- **Service worker with an offline queue**: strong, but it takes time; the in-memory queue covers the demo.

## Make it count in the README

List the libraries and say why you chose each one, and what you built yourself. For example: "Used dnd-kit for accessible dragging; built the optimistic updates, the ordering, the conflict rule and the reconnect logic myself."

Add measurements, such as the time from one user's drop to the other user's screen, behaviour at 1,000 cards and what happens after 30 seconds offline. A short recording of two browsers side by side says more than any text. Reviewers value that reasoning more than the stack itself.
