# React Bits (vendored)

Source-vendored from https://reactbits.dev — flavor **TS + plain CSS**
(`-TS-CSS`), MIT + Commons Clause. Each component is a directory of owned
source; nothing resolves from an npm package at runtime.

## Installed

| Component | Path | Use |
|---|---|---|
| SplitText | `SplitText/SplitText.tsx` | GSAP character/word reveal — hero headlines |
| BlurText | `BlurText/BlurText.tsx` | Motion blur-in — subtle section intros |
| Magnet | `Magnet/Magnet.tsx` | Magnetic hover pull — CTA buttons |
| ShinyText | `ShinyText/` | CSS shine sweep — labels, badges |
| TiltedCard | `TiltedCard/` | 3D tilt + glare layers — feature cards |

Deps installed: `gsap`, `@gsap/react`, `motion`.

## Usage

```tsx
import SplitText from '@/components/react-bits/SplitText/SplitText';
import Magnet from '@/components/react-bits/Magnet/Magnet';

<SplitText text="Pre-loved, priced right" />
<Magnet><Button>Sell yours</Button></Magnet>
```

Every file starts `'use client'` — safe inside the App Router.

## Adding more

```bash
# Fetch a component's registry JSON and vendor it the same way:
curl -s "https://reactbits.dev/r/<Name>-TS-CSS.json" | jq '.files[].content'
# or use the shadcn CLI once components.json exists:
npx shadcn@latest add @react-bits/<Name>-TS-TW
# or jsrepo:
npx jsrepo@latest add https://reactbits.dev/r/<Name>-TS-CSS
```

Flavors: `JS|TS` then `CSS|TW`. We use `TS-CSS` — plain CSS files, no
`cn()`/tailwind-merge dependency. TW variants assume shadcn-style `cn`.
Heavier components (shader backgrounds, 3D) pull `three`/`@react-three/*` —
check the registry's `dependencies` before adding.

## Lenis

Site-wide smooth scroll lives in `src/components/SmoothScroll.tsx`, mounted
in `src/app/layout.tsx`. Self-gates on `prefers-reduced-motion` + the app's
`reduce-motion` class; scrolls to top on route change. Programmatic scroll:

```tsx
import { useLenis } from 'lenis/react';
const lenis = useLenis();
lenis?.scrollTo('#section', { offset: -80 });
```
