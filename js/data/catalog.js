// Dragon catalog (486 records from the original Unity package) + presentation data.

export const COLOR_HEX = {
  'Glacier Blue': 0x86cff5,
  Obsidian: 0x2b2536,
  'Rose Gold': 0xe2a08c,
  Magenta: 0xd02f8c,
  Silver: 0xc4cad3,
  Jade: 0x3daa7c,
  Indigo: 0x4a3db0,
  Pearl: 0xeee6da,
  Ivory: 0xf1e8cc,
  Emerald: 0x1f9e58,
  Crimson: 0xbf1e35,
  Violet: 0x8a4fdf,
  Cobalt: 0x1f4cbc,
  Teal: 0x1a9393,
  Turquoise: 0x35cfc2,
  Copper: 0xc06636,
  Amber: 0xf0a020,
  Onyx: 0x1a1a20,
};

// PBR hints per color name
export const COLOR_MAT = {
  Silver: { metalness: 0.75, roughness: 0.3 },
  'Rose Gold': { metalness: 0.7, roughness: 0.3 },
  Copper: { metalness: 0.65, roughness: 0.35 },
  Obsidian: { metalness: 0.25, roughness: 0.22, clearcoat: 1 },
  Onyx: { metalness: 0.3, roughness: 0.2, clearcoat: 1 },
  Pearl: { metalness: 0.1, roughness: 0.3, iridescence: 1 },
  'Glacier Blue': { metalness: 0.15, roughness: 0.35, clearcoat: 0.5 },
};

export const COLOR_TR = {
  'Glacier Blue': 'Buzul Mavisi', Obsidian: 'Obsidyen', 'Rose Gold': 'Roze Altın', Magenta: 'Macenta',
  Silver: 'Gümüş', Jade: 'Yeşim', Indigo: 'Çivit', Pearl: 'İnci', Ivory: 'Fildişi', Emerald: 'Zümrüt',
  Crimson: 'Kızıl', Violet: 'Menekşe', Cobalt: 'Kobalt', Teal: 'Camgöbeği', Turquoise: 'Turkuaz',
  Copper: 'Bakır', Amber: 'Kehribar', Onyx: 'Oniks',
};

export const WING_TR = {
  'Broad Feather': 'Geniş Tüylü', Frilled: 'Fırfırlı', Fin: 'Yüzgeçli', Crystal: 'Kristal', Sail: 'Yelken',
};

export const HORN_TR = {
  Crowned: 'Taçlı', Short: 'Kısa', Curved: 'Kıvrık', Crystal: 'Kristal', Antler: 'Geyik', None: 'Boynuzsuz',
  Backward: 'Geriye', Spiral: 'Sarmal', Twin: 'Çift',
};

export const BIOMES = ['WinterForest', 'Volcano', 'SkyIslands', 'Ocean', 'Space'];

export const BIOME_TR = {
  WinterForest: 'Kış Ormanı', Volcano: 'Volkan', SkyIslands: 'Gökyüzü Adaları', Ocean: 'Okyanus', Space: 'Uzay',
};

// Elemental glow (eyes, breath, runes) by home biome
export const ELEMENT = {
  WinterForest: { glow: 0x7fe8ff, breath: 0xaef4ff, core: 0xffffff, name: 'Buz' },
  Volcano: { glow: 0xff7a1a, breath: 0xff6a00, core: 0xffe27a, name: 'Ateş' },
  SkyIslands: { glow: 0xffe066, breath: 0xfff1a8, core: 0xffffff, name: 'Fırtına' },
  Ocean: { glow: 0x3af0d0, breath: 0x4ad8ff, core: 0xe0ffff, name: 'Su' },
  Space: { glow: 0xc77dff, breath: 0xb46bff, core: 0xffe0ff, name: 'Yıldız' },
};

export const ABILITIES = {
  'Gale Dash': { tr: 'Fırtına Atılışı', desc: 'Kısa süre çok hızlı uçarsın, dokunulmaz olursun.', cooldown: 10, icon: '💨' },
  'Meteor Dive': { tr: 'Meteor Dalışı', desc: 'İleri atılır, çevrendeki avcılara şok dalgası vurursun.', cooldown: 12, icon: '☄️' },
  'Star Pulse': { tr: 'Yıldız Nabzı', desc: 'Etrafına parlayan bir enerji dalgası yayarsın.', cooldown: 12, icon: '✨' },
  'Tidal Veil': { tr: 'Gelgit Peçesi', desc: 'Su kalkanı hasarı emer ve canını yeniler.', cooldown: 16, icon: '🌊' },
  'Magma Shield': { tr: 'Magma Kalkanı', desc: 'Yakıcı kalkan: dokunan avcı yanar.', cooldown: 15, icon: '🛡️' },
  'Solar Burst': { tr: 'Güneş Patlaması', desc: 'Göz kamaştıran ışık, avcıları sersemletir.', cooldown: 14, icon: '☀️' },
  'Thunder Call': { tr: 'Gök Gürültüsü', desc: 'En yakın avcılara yıldırım düşürürsün.', cooldown: 12, icon: '⚡' },
  'Frost Breath': { tr: 'Ayaz Nefesi', desc: 'Önündeki avcıları dondurur.', cooldown: 11, icon: '❄️' },
  'Phantom Cloak': { tr: 'Hayalet Pelerini', desc: 'Görünmez olursun, avcılar izini kaybeder.', cooldown: 16, icon: '👻' },
};

export const RARITY = [
  null,
  { tr: 'Sıradan', color: '#b8c4d0' },
  { tr: 'Nadir', color: '#4fc3ff' },
  { tr: 'Epik', color: '#b06bff' },
  { tr: 'Efsanevi', color: '#ffb02e' },
  { tr: 'Mitik', color: '#ff4f7a' },
];

let catalog = null;

export async function loadCatalog() {
  if (catalog) return catalog;
  const res = await fetch('data/Dragons486.json');
  const json = await res.json();
  catalog = json.dragons;
  if (catalog.length !== 486) console.warn('Ejderha kataloğunda 486 kayıt bekleniyor, bulunan:', catalog.length);
  return catalog;
}

export function getDragon(id) {
  return catalog ? catalog[id - 1] ?? catalog.find((d) => d.id === id) : null;
}

export function allDragons() {
  return catalog ?? [];
}

/** Turkish display name: "Aether wing 001" → "Aether Wing" (number kept as #). */
export function displayName(d) {
  const parts = d.name.split(' ');
  const num = parts.pop();
  return { title: parts.map((p) => p[0].toUpperCase() + p.slice(1)).join(' '), num: '#' + num };
}
