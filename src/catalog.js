/** Catalogue de démonstration : tous les prix sont fictifs, en euros. */
export const CATALOG = {
  // `name` complète la description du tirage, `label` nomme le bouton.
  shape: {
    carre: { label: 'Carré', name: 'format carré', price: 0 },
    rond: { label: 'Rond', name: 'format rond', price: 15 },
  },
  size: {
    20: { label: '20 cm', name: 'tirage 20 cm', price: 49, factor: 1 },
    30: { label: '30 cm', name: 'tirage 30 cm', price: 79, factor: 1.4 },
    50: { label: '50 cm', name: 'tirage 50 cm', price: 139, factor: 2.2 },
  },
  frame: {
    aucun: { label: 'Sans cadre', name: 'sans cadre', price: 0 },
    noir: { label: 'Noir', name: 'cadre noir', price: 29 },
    bois: { label: 'Bois', name: 'cadre bois', price: 39 },
    alu: { label: 'Alu', name: 'cadre alu', price: 35 },
  },
  finish: {
    mat: { label: 'Papier mat', name: 'papier mat', price: 0 },
    verre: { label: 'Verre', name: 'sous verre', price: 19 },
    acrylique: { label: 'Acrylique', name: 'bloc acrylique', price: 45 },
  },
};

/** Forme, cadre et finition coûtent plus cher sur un grand tirage : leur prix suit le coefficient de la taille. */
export function quote(config) {
  const size = CATALOG.size[config.size];
  const lines = [{ label: size.name, price: size.price }];
  for (const key of ['shape', 'frame', 'finish']) {
    const option = CATALOG[key][config[key]];
    if (option.price) lines.push({ label: option.name, price: Math.round(option.price * size.factor) });
  }
  return { lines, total: lines.reduce((sum, line) => sum + line.price, 0) };
}

export const describe = (config) => ['size', 'shape', 'frame', 'finish'].map((k) => CATALOG[k][config[k]].name).join(', ');

const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const formatPrice = (value) => euros.format(value);
