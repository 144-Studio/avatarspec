// For talking with any name: which of the style's own mouths to show for each mouth shape. The names of its shapes come
// from the face file made for the talking page; a shape the package doesn't have yet falls back to its open or shut mouth.

/**
 * @param {{ set: string, mouths: Record<string, string | string[]> }} face the face file
 * @param {{ expressionParts: string[], talkFrames?: { open: string[], closed: string[] } }} renderer from avatar.json
 * @param {{ components: Record<string, { variants: object }> }} definition the package's drawing file
 * @returns {{ set: string, part: string, map: Record<string, string> } | null} null when it has no mouth of its own to move
 */
export function mouthsFor(face, renderer, definition) {
  const part = ['mouth', 'expression'].find((p) => renderer.expressionParts.includes(p) && definition.components[p]);
  if (!part || !renderer.talkFrames) return null;
  const own = Object.keys(definition.components[part].variants), { open: [open], closed: [shut] } = renderer.talkFrames;
  if (![open, shut].every((v) => own.includes(v))) return null;
  const map = {};
  for (const [shape, art] of Object.entries(face.mouths)) {
    const variant = [art].flat().at(-1).match(/id="[a-z]+-([A-Za-z0-9]+)-/)?.[1];
    map[shape] = own.includes(variant) ? variant : shape === 'closed' ? shut : open;
  }
  if (map.pucker === open && map.round !== open) map.pucker = map.round;
  return new Set(Object.values(map)).size > 2 ? { set: face.set, part, map } : { set: 'open-close', part, map: { closed: shut, open } };
}
