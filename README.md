# Poke the Jelly

A soft, see-through jelly you can poke, stretch, squash and drop, right in your browser.

**[Play with it](https://quentin-drucker.github.io/poke-the-jelly/)**

https://github.com/user-attachments/assets/3ef6f8af-ea50-449b-917a-ce215948ff1f

The trailer is filmed from the real thing, with sound. [Watch it in full HD](https://quentin-drucker.github.io/poke-the-jelly/trailer.mp4).

![A strawberry jelly being pulled off a marble counter](public/preview.jpg)

## Things to try

- **Press** the jelly to dent it. **Drag** it to stretch it, then let go.
- **Drag the background** to look around, and scroll or pinch to zoom.
- Run a physics test: **Drop**, **Squash**, **Shake**, **Twist** or **Spin**. Slow motion makes them better.
- **Press** it under a slow steel ram until it oozes past the rim, then watch it spring back.
- Turn on **Slice** and draw lines across the jelly to cut it into separate soft pieces. **Mend** fuses them back together.
- Tap **Inflate** a few times to pump it up. Stop, and the air rushes out.
- Change the flavor, shape, firmness, viscosity, clarity, gravity and setting. **Copy link** shares that exact jelly.
- Keyboard: `Space` pokes from above, `H` hides the controls.

## How it works

**Physics** ([`src/physics.js`](src/physics.js)). The jelly is a solid, not a wobbling surface. About 2,500 tetrahedra
are simulated 600 times a second as a nearly incompressible neo-Hookean material, using extended position-based
dynamics (XPBD). Viscosity is friction between neighboring points, so it calms the wobble without slowing a fall.

**Shapes** ([`src/shapes.js`](src/shapes.js)). Each shape is one distance function. It produces both the smooth
mesh you see and the coarse lattice that is simulated. Moving-least-squares weights tie the two together. Slicing
splits that function along the blade, rebuilds both halves, and hands the motion over to them.

**Rendering** ([`src/shaders.js`](src/shaders.js), [`src/renderer.js`](src/renderer.js)). Custom Three.js shaders:

- Rays bend into the gel, find the far side, and bend (or reflect) again on the way out.
- Color comes from the distance light travels through the gel, so thick parts are deeper.
- Light scattered inside is added up along the ray, using depth as seen from the lamp.
- The colored light on the table is the key light refracted through the actual deformed mesh.
- Rooms, table materials and sounds are all generated in code. There are no image or audio files to load.

It stays efficient by pausing completely when the jelly is still, and by lowering resolution if a device can't keep up.

## Run it locally

Needs Node.js 22 or later.

```sh
npm install
npm run dev
npm test
```

Every push to `main` is tested, built and published to GitHub Pages.
