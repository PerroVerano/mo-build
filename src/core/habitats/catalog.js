import { designs } from './designs.js';
import { symbols, planes, categories } from './symbols.js';

export const habitats = new Map(designs.map((row) => [row.id, row]));
export const habitatId = (number) => 'hab:' + number;
export const habitatSymbols = symbols.map(([number, name, symbol, w, d, loadValue, options]) => {
  const { plane, ...properties } = options || {};
  const spec = { id: habitatId(number), number, name, symbol, w, d, loadValue, ...properties };
  if (plane) {
    const [width, height, excluded] = planes[plane];
    spec.surfaces = [{ width, height, excluded }];
  }
  return spec;
});

const groups = new Map(Object.entries(categories).map(([key, list]) => [key, new Set(list)]));
export function matches(spec, match) {
  if (!spec || spec.restriction || spec.type === 35) return false;
  const number = spec.number ?? spec.entityId;
  return typeof match === 'number' ? number === match : !!groups.get(match)?.has(number);
}

export function summary(design) {
  return [
    design.site + ' ' + design.size + '×' + design.size,
    '★'.repeat(design.stars),
    design.reward + ' 足迹',
    design.neighbor && '友邻 ' + design.neighbor,
    design.creature && '关联生物 ' + design.creature,
  ]
    .filter(Boolean)
    .join(' · ');
}
