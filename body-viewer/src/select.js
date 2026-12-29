// What counts as one muscle when someone taps it: both sides of the body, and all heads of a muscle that belong to the same group.
const HEAD = /_(clavicular|sternocostal|abdominal|upper|middle|lower|long|short|lateral|medial|anterior|posterior)$/,
  name = id => id.replace(/_[rl]$/, '').replace(HEAD, '');
/** All cells that belong to the tapped one. map: from muscleMap(). */
export function wholeMuscle(model, map, cell) {
  const one = heads(model, map, cell),
    hit = at(model, cell),
    twin = hit && model.structures.find(s => s.id !== hit.id && s.id.replace(/_[rl]$/, '') === hit.id.replace(/_[rl]$/, ''));
  const all = new Set([...one, ...(twin ? heads(model, map, twin.cell) : [])]);
  for (const q of model.patches) if (all.has(at(model, q.cell).cell)) all.add(q.cell);
  return all;
} // patches: spots where it covers another muscle
const at = (model, cell) => {
  const patch = model.patches.find(p => p.cell === cell);
  return patch ? model.structures.find(s => s.id === patch.covering) : model.structures.find(s => s.cell === cell);
};
function heads(model, map, cell) {
  const hit = at(model, cell),
    sheetOf = hit && model.structures.find(s => s.surface?.includes(hit.id)),
    own = sheetOf || hit;
  if (!own) return new Set([cell]);
  const group = map.groupOf(own.cell),
    out = new Set(map.together(cell));
  for (const s of model.structures)
    if (s.layer === own.layer && name(s.id) === name(own.id) && map.groupOf(s.cell) === group)
      for (const c of map.together(s.cell)) out.add(c);
  return out;
}
