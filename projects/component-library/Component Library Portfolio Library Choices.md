# Component Library Portfolio: Library Choices

Dec 7, 2026 · @Kevin

Use libraries for the tooling around the components; build the components yourself. A component library is the one project where the components are the product, so reviewers judge the API design, the accessibility and the keyboard behaviour of each one. A wrapper around someone else's components shows none of that.

## Use these

These are the professional standard; nobody expects you to rebuild them.

| Area | Library | Why |
| --- | --- | --- |
| Frontend core | React + TypeScript + Vite | The expected baseline |
| Frontend core | Tailwind CSS with CSS variables | Design tokens as variables make the dark and light themes one switch |
| Frontend core | TanStack Query | Loads `/api/component-library` for the data table and the searchable select |
| Frontend core | Zod | Validation of the multi-step form, one schema per step |
| Positioning | Floating UI | Placement, flipping and collision handling for dropdown, select and date picker; hard to get right and not what you are judged on |
| Dates | date-fns or Temporal | Date arithmetic and formatting for the date picker |
| Variants | clsx + class-variance-authority | Readable size and colour variants without string juggling |
| Quality | Vitest + React Testing Library | Behaviour tests per component: keyboard, focus, controlled and uncontrolled use |
| Quality | Playwright + axe-core | Automated accessibility checks and a few real-browser keyboard flows |
| Quality | ESLint with jsx-a11y, Prettier, GitHub Actions CI | Signals seniority |
| Backend | Fastify + pg | Already there: `apps/api/src/projects/component-library` |

## Build these yourself

This is your showcase.

- **The components**: data table, modal, dropdown, searchable select, date picker, toasts and multi-step form, each from plain elements
- **Accessibility**: the WAI-ARIA pattern for each one (dialog, menu, combobox, grid), with roles, labels, focus trap and focus return written by you
- **Keyboard navigation**: arrow keys, Home/End, type-ahead, Escape and roving tabindex; reviewers try exactly this
- **Controlled and uncontrolled APIs**: every component works with `value`/`onChange` and with `defaultValue`, through one small `useControllableState` hook
- **Composition**: compound components (`<Select>`, `<Select.Option>`) over long prop lists, with types that prevent wrong combinations
- **The data table**: server-side paging, sorting and filtering against `/employees`, column definitions, row selection, loading and empty states
- **The searchable select**: debounced requests to `/options/:field`, cancellation of stale requests, highlighted matches
- **The playground**: live controls for the props of each component, with the matching code snippet
- **Theming and responsiveness**: tokens for colour, spacing and radius; the table collapses to cards and the modal to a sheet on mobile

## Avoid or use with care

| Library | Risk | Advice |
| --- | --- | --- |
| MUI, Ant Design, Chakra, Mantine | They are the finished version of your project | Do not use them; read their source and docs for API ideas |
| shadcn/ui | Copying it in is not building a library | Good reference for structure and variants; write your own |
| Radix, React Aria, Headless UI | They solve the accessibility you want to show | Compare your behaviour against them; if you use one, say so and pick only a primitive you can explain, such as a focus scope |
| TanStack Table | Takes over the data table's logic | Fine for a production app; here the table logic is part of the showcase |
| react-datepicker, react-select, react-hot-toast | Each one replaces a whole component on your list | Build these; they are the list |
| Framer Motion | Easy to overdo | CSS transitions cover modal and toast; respect `prefers-reduced-motion` |
| Anything you can't explain | Every dependency is an interview question | Only add what you can justify |

## Optional, only if justified

- **Storybook**: the usual home of a component library. Use it instead of a hand-built playground if you would rather spend the time on the components; do not build both.
- **TanStack Virtual**: when the data table shows thousands of rows at once. With server-side paging you may never need it.
- **React Hook Form**: for the multi-step form, if you want to show integration of your inputs with a form library.
- **Publishing as a package**: a build with type declarations and tree-shaking shows you know how libraries are shipped, but it takes time.

## Make it count in the README

List the libraries and say why you chose each one, and what you built yourself. For example: "Used Floating UI for positioning; built the combobox, focus management, keyboard navigation and controlled/uncontrolled state myself, following the WAI-ARIA Authoring Practices."

Add measurements, such as axe and Lighthouse accessibility results, bundle size per component and test coverage. Reviewers value that reasoning more than the stack itself.
