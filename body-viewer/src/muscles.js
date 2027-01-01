// From effort per muscle group to effort per palette cell of the body model.
/** Where hidden muscles lie: 0 upper back, shoulders and neck, 1 lower back, 2 belly, 3 hips. Glass opens only for those of its own spot. */
const SPOT = { lower_back: 1, hip_flexors: 2, deep_core: 2, hip_abductors: 3 };
export function muscleMap(model, data) {
  const base = id => id.replace(/_[rl]$/, ''),
    cellsOf = {},
    groupOf = new Map(),
    byId = new Map(model.structures.map(s => [s.id, s])),
    sideOf = new Map(model.structures.map(s => [s.cell, /_[rl]$/.exec(s.id)?.[0]]));
  for (const [g, d] of Object.entries(data.groups)) {
    const list = model.structures.filter(
      s => s.layer === 'muscles' && d.from.includes(s.group) && (!d.only || d.only.includes(base(s.id))),
    );
    if (!list.length) throw new Error('no muscles for ' + g);
    cellsOf[g] = [
      ...list.flatMap(s => [s.cell, ...(s.surface || []).map(x => byId.get(x).cell)]),
      ...model.structures.filter(s => d.cover?.includes(base(s.id))).map(s => s.cell),
    ];
    cellsOf[g].forEach(c => groupOf.set(c, g));
  }
  const helpers = new Map(
    model.structures.flatMap(s => {
      const h = data.helpers?.[base(s.id)];
      return h ? [[s.cell, { id: base(s.id), ...h }]] : [];
    }),
  );
  const kind = new Map(model.structures.map(s => [s.cell, s.layer]));
  model.patches.forEach(p => kind.set(p.cell, 'muscles'));
  return {
    kind,
    groupOf(cell) {
      const p = model.patches.find(p => p.cell === cell);
      return groupOf.get(cell) || (p && groupOf.get(byId.get(p.covering).cell)) || null;
    },
    /** A small muscle that only helps the group it counts with, { id, name, of, line, share }, or null. */
    helper: cell => helpers.get(cell) ?? null,
    /** Colours that mean work are weaker on the helpers. Changes and returns cells. */
    soften(cells) {
      for (const [c, h] of helpers) if (cells.has(c)) cells.set(c, cells.get(c) * h.share);
      return cells;
    },
    /** A tapped cell and everything drawn with it: the muscle, its tendon sheet and the spots where it covers another muscle. */
    together(cell) {
      const p = model.patches.find(p => p.cell === cell),
        hit = p ? byId.get(p.covering) : model.structures.find(s => s.cell === cell),
        m = model.structures.find(s => s.surface?.includes(hit?.id)) || hit;
      return new Set(
        [
          cell,
          m?.cell,
          ...(m?.surface || []).map(x => byId.get(x).cell),
          ...model.patches.filter(q => q.covering === m?.id).map(q => q.cell),
        ].filter(c => c != null),
      );
    },
    /** Map of cell to effort. A spot with a deep muscle under it takes the colour of the muscle on top; hidden() says which deep ones show. */
    cells(load, side, other) {
      const off = side && (side === 'r' ? '_l' : '_r'),
        idle = new Set(off ? model.structures.filter(s => s.id.endsWith(off)).map(s => s.cell) : []); // a one-arm exercise colours one side
      const out = new Map();
      for (const [g, v] of Object.entries(load)) {
        if (!cellsOf[g]) throw new Error('unknown muscle group ' + g);
        for (const c of cellsOf[g]) if (!idle.has(c)) out.set(c, Math.max(out.get(c) || 0, v));
      }
      for (const [g, v] of Object.entries((side && other) || {})) for (const c of cellsOf[g]) if (idle.has(c)) out.set(c, v); // what the other side does, such as the rear leg of a split squat
      for (const p of model.patches) {
        const v = out.get(byId.get(p.covering).cell);
        if (v) out.set(p.cell, v);
      }
      return out;
    },
    /** Muscles worth showing through another one that lies on top. cells: from cells(). group: everything hidden of this one. rest: only through muscles without a colour, for colours that don't mean work; otherwise those that work harder than the one on top. Returns { deep: cell to its spot, tops: cell to the spots it covers, a bit each }, or null. */
    hidden(cells, { group = null, rest = false } = {}) {
      const deep = new Map(),
        tops = new Map(),
        of = id => cells.get(byId.get(id).cell) || 0,
        cover = (id, spot) => {
          for (const c of [byId.get(id).cell, ...model.patches.filter(q => q.covering === id).map(q => q.cell)])
            tops.set(c, (tops.get(c) || 0) | (1 << spot));
        },
        open = (p, id, shown) => {
          const g = groupOf.get(byId.get(id).cell),
            spot = SPOT[g] || 0;
          cover(p.covering, spot);
          for (const other of p.deep) {
            const its = groupOf.get(byId.get(other).cell);
            if (!its || (!shown.includes(other) && its !== g)) cover(other, spot); // what lies between them turns to glass too
          }
        };
      for (const p of model.patches) {
        const over = groupOf.get(byId.get(p.covering).cell),
          mine = p.deep.map(id => groupOf.get(byId.get(id).cell)),
          shown = p.deep.filter(
            (id, i) =>
              mine[i] && mine[i] !== over && (group ? mine[i] === group : of(id) > (rest && of(p.covering) ? 1 : of(p.covering))),
          );
        for (const id of shown) {
          const g = groupOf.get(byId.get(id).cell),
            spot = SPOT[g] || 0,
            side = /_[rl]$/.exec(id)?.[0];
          for (const c of cellsOf[g]) if (!side || (sideOf.get(c) ?? side) === side) deep.set(c, spot);
          open(p, id, shown);
        }
      }
      // a muscle that lies mostly under another one never opens this one by itself, but a window that is open goes on here as long as this one rests
      for (const p of model.patches)
        for (const id of p.also || []) if (deep.has(byId.get(id).cell) && (group || !of(p.covering))) open(p, id, [id]);
      for (const c of deep.keys()) tops.delete(c);
      return deep.size ? { deep, tops } : null;
    },
    /** The long muscles along the spine reach up to the head; as "lower back" only their lower part has a colour. */
    low: model.patches.length ? cellsOf.lower_back || [] : [],
    /** Cells of the muscles of other groups that lie under a cell, or null. */
    under(cell) {
      const own = model.patches.find(p => p.cell === cell)?.covering ?? model.structures.find(s => s.cell === cell)?.id,
        all = new Set(
          model.patches
            .filter(p => p.covering === own)
            .flatMap(p => p.deep)
            .map(id => byId.get(id).cell)
            .filter(c => groupOf.get(c) && groupOf.get(c) !== groupOf.get(byId.get(own).cell)),
        );
      return all.size ? all : null;
    },
    cellsOf,
  };
}
