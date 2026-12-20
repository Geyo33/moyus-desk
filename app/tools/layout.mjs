// Shared scene numbers for the generator (screen space, 64×64 frame). Their own module so
// shapes.mjs and props.mjs can both use them without importing each other.

/** Top edge of the desk. */
export const DESK_TOP = 48;
/** Spine of the open book on the desk. */
export const SPINE_X = 26;

/** Scene size and where the 64×64 character frame starts (mirror of src/lib/companion/scene.ts; a test checks they match). */
export const SCENE_W = 192;
export const SCENE_H = 108;
export const CHAR_X = 128;
