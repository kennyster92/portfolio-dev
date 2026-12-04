# Search Catalogue Portfolio: Library Choices

Dec 3, 2026 · @Kevin

Use libraries for infrastructure; build the parts you want to be judged on yourself. With a frontend focus, reviewers judge the UI, state handling and data flow, so that is where your own code should be.

## Use these

These are the professional standard; nobody expects you to rebuild them.

| Area | Library | Why |
| --- | --- | --- |
| Frontend core | React + TypeScript + Vite | The expected baseline |
| Frontend core | TanStack Query | Server state, caching, request cancellation; shows modern data fetching |
| Frontend core | React Router or TanStack Router | Routing, and keeping search state in the URL |
| Frontend core | Zod | Validation, with types shared between frontend and backend |
| Frontend core | Tailwind CSS or CSS Modules | Styling; either is fine, be consistent |
| Backend | Fastify (or Express) | API layer |
| Backend | meilisearch client | Search engine access |
| Backend | pg, Drizzle or Prisma | Database access |
| Backend | Docker Compose | Shows you can run a multi-service setup |
| Quality | Vitest + React Testing Library | Component and hook tests |
| Quality | Playwright | One or two end-to-end tests of the search flow |
| Quality | ESLint + Prettier, GitHub Actions CI | Signals seniority |
| Accessibility | React Aria or Headless UI | Accessible dialogs, popovers and checkboxes without reinventing focus handling |

## Build these yourself

This is your showcase.

- **The search UI**: search box, result cards, facet sidebar, active filter chips, pagination or infinite scroll
- **Custom hooks**: `useDebounce`, URL search-param sync, keyboard navigation (arrow keys through results, `/` to focus search)
- **States**: highlighting of matched text, plus empty, loading and error states with skeleton loaders
- **The search state model**: how query, filters, sort and page live in the URL and stay in sync; reviewers often look at exactly this
- **Responsive layout**: the facet sidebar becomes a filter drawer on mobile
- **Performance work**: lazy images, virtualised long lists, avoiding unnecessary re-renders

## Avoid or use with care

| Library | Risk | Advice |
| --- | --- | --- |
| InstantSearch / instant-meilisearch widgets | They build your whole showcase for you | Fine for a prototype; replace them before showing the project |
| MUI, Ant Design, Chakra | The result looks generic | Use primitives (Radix) plus your own styling |
| shadcn/ui | The stock look is very recognisable | Acceptable since you own the code; restyle and adapt it |
| Redux | Overkill here | TanStack Query + URL state + a little useState is the modern answer |
| Fuse.js alongside Meilisearch | Mixing approaches looks confused | Pick one search approach |
| Anything you can't explain | Every dependency is an interview question | Only add what you can justify |

## Optional, only if justified

- **TanStack Virtual**: when you render hundreds of results in one list. Building a simple version yourself is a good learning exercise.
- **Framer Motion**: subtle transitions only; too much animation looks junior.
- **Storybook**: documents your components. Strong for frontend roles, but it takes time.

## Make it count in the README

List the libraries and say why you chose each one, and what you built yourself. For example: "Used Radix for accessible primitives; built the facet system, URL state sync and keyboard navigation myself."

Add measurements, such as search latency and Lighthouse scores. Reviewers value that reasoning more than the stack itself.
