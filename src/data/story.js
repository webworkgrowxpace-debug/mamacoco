// Words and arrangement for the storytelling chapters.

// Only pairings from a product's name, pack line or the catalogue's ingredient lists. Four at most fit the answer.
// also: more snacks it is in. They show it on their own page, but there is no room for them in the answer.
// x/y: resting place on the "laid out" grid is computed; from: scatter start (vw, vh, deg, depth).
export const ingredients = [
  { id: 'oats', label: 'Oats', img: 'oat-d', w: 122, h: 112, size: 0.62, from: [-34, -26, -60, 1.6], in: ['mini-oats-cookies', 'oats-cookies', 'nutella-oats-bar'] },
  { id: 'wheat', label: 'Wheat', img: 'wheat', w: 354, h: 235, size: 0.92, from: [30, -30, 30, 1.9], in: ['mini-wheat-cookies', 'wheat-cookies', 'homestyle-wheat-cookies'] },
  { id: 'makhana', label: 'Makhana', img: 'makhana-b', w: 242, h: 240, size: 0.95, from: [-8, 30, 80, 2.1], in: ['classic-granola-bar'] },
  { id: 'almonds', label: 'Almonds', img: 'almond-a', w: 248, h: 224, size: 0.9, from: [38, 14, -90, 1.4], in: ['signature-7', 'classic-granola-bar', 'choco-balls', 'protein-mix'], also: ['dark-confection', 'milky-confection'] },
  { id: 'cashews', label: 'Cashews', img: 'cashew-a', w: 234, h: 300, size: 0.95, from: [-40, 20, 120, 1.5], in: ['signature-7', 'mini-oats-cookies', 'oats-cookies', 'protein-mix'], also: ['dark-confection', 'milky-confection'] },
  { id: 'hazelnuts', label: 'Hazelnuts', img: 'hazel-a', w: 236, h: 244, size: 0.9, from: [10, -36, -40, 1.3], in: ['nutella-oats-bar'] },
  { id: 'pumpkin', label: 'Pumpkin seeds', img: 'pumpkin-b', w: 148, h: 244, size: 0.82, from: [-22, 4, 150, 1.2], in: ['signature-7', 'mini-oats-cookies', 'oats-cookies', 'protein-mix'] },
  { id: 'fruit', label: 'Dried fruits', img: 'fruit-b', w: 196, h: 158, size: 0.75, from: [22, 34, 60, 1.7], in: ['classic-granola-bar', 'choco-balls', 'dark-confection', 'milky-confection'] },
  { id: 'rose', label: 'Rose petals', img: 'rose', w: 316, h: 310, size: 1.05, from: [44, -8, -30, 1.1], in: ['signature-7'] },
  { id: 'chocolate', label: 'Chocolate', img: 'choc-chunk', w: 303, h: 292, size: 1, from: [-46, -4, 40, 1.8], in: ['choco-butter-cookies', 'choco-balls', 'nutella-oats-bar', 'mini-wheat-cookies'] },
]

// A wall calendar, the way every Kerala kitchen has one. No real dates, only moods.
export const calendar = [
  { title: ['The oats', 'come out.'], scene: 'mini-oats', crop: '4% 72%', zoom: 2.5, day: 3, scribble: 'get the oats out' },
  { title: ['Cookies', 'happen.'], scene: 'mini-oats', crop: '92% 92%', zoom: 2, day: 12, scribble: 'cookies! do not touch' },
  { title: ['The jars', 'fill up.'], scene: 'mini-oats', crop: '56% 56%', zoom: 1.35, day: 20, scribble: 'jars, lids, labels' },
  { title: ['The jars', 'go empty.'], scene: 'wheat', crop: '0% 78%', zoom: 1.9, day: 28, scribble: 'who finished it?' },
]

// Morning to midnight. Vertical scroll moves the clock, the light and the snacks.
export const day = [
  { at: 7 * 60, product: 'protein-mix', bits: ['almond-b', 'pumpkin-b'], say: ['Up', 'early'], tell: 'The first spoon of the day is the quiet one.', ground: '#fff3dd', ink: '#2a120a' },
  { at: 11 * 60, product: 'nutella-oats-bar', bits: ['hazel-c', 'oat-d'], say: ['Hold', 'on'], tell: 'Lunch is an hour away. This is how you get there.', ground: '#ffb21a', ink: '#2a120a' },
  { at: 16 * 60, product: 'masala-biscuits', bits: ['masala-cookie', 'wheat'], say: ['Chai', 'time'], tell: 'Four o’clock. The kettle is on and the lid comes off.', ground: '#c2451d', ink: '#fff3dd' },
  { at: 20 * 60 + 30, product: 'choco-balls', bits: ['choc-chunk', 'splash'], say: ['Just', 'one'], tell: 'After dinner, everyone takes one. Then everyone lies.', ground: '#7e1f18', ink: '#fff3dd' },
  { at: 23 * 60 + 45, product: 'choco-butter-cookies', bits: ['choco-butter-pile', 'splash'], say: ['Lights', 'off'], tell: 'The kitchen is dark. The jar is not where it was.', ground: '#1c0b06', ink: '#ffb21a' },
]

export const seven = [
  { name: 'Roasted watermelon seeds', img: 'seed-a', w: 112, h: 46 },
  { name: 'Pumpkin seeds', img: 'pumpkin-b', w: 148, h: 244 },
  { name: 'Sunflower seeds', img: 'seed-b', w: 96, h: 38 },
  { name: 'Almonds', img: 'almond-a', w: 248, h: 224 },
  { name: 'Cashews', img: 'cashew-a', w: 234, h: 300 },
  { name: 'Raisins', img: 'fruit-c', w: 178, h: 228 },
  { name: 'Dried rose petals', img: 'petal-a', w: 132, h: 64 },
]

// Real pixel sizes of the loose ingredients, so nothing shifts while they load.
export const bitSize = {
  'almond-a': [248, 224],
  'almond-b': [212, 242],
  'cashew-a': [234, 300],
  'cashew-b': [158, 166],
  'choc-chunk': [303, 292],
  'choco-butter-pile': [304, 226],
  'cookie-broken': [444, 198],
  'cookie-mini-a': [336, 181],
  'cookie-mini-b': [297, 228],
  'cookie-stack': [413, 303],
  'cranberry': [202, 252],
  'fruit-b': [196, 158],
  'hazel-a': [236, 244],
  'hazel-c': [273, 249],
  'makhana-b': [242, 240],
  'masala-cookie': [376, 372],
  'oat-a': [142, 120],
  'oat-c': [108, 148],
  'oat-cookie': [316, 234],
  'oat-d': [122, 112],
  'oat-f': [124, 80],
  'pistachio': [130, 184],
  'pumpkin-b': [148, 244],
  'ragi-cookie': [351, 260],
  'ragi-mini-cookie': [330, 292],
  'rose': [316, 310],
  'splash': [335, 418],
  'wheat': [354, 235],
}
