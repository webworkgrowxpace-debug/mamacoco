// What the printed labels say, by product id (label PDFs, 23 December 2026). Merged into products.js.
// A size without its own entry uses its snack's.
// allergens: from the ingredient list, so it also names what a printed allergen line left out (milk in the oats
//   cookies and the confections, soy in the traditional mix).
// nutrition: amounts as printed. The % RDA column is left out, because several printed percentages are wrong.
// claims: as printed. "Gluten Free" on the Protein Mix jar is left out on purpose: the mix contains wheat.
// label: file in /public/img/labels. Only labels whose allergen line matches the ingredients are shown.

const COOL = 'Store in a cool, dry place away from direct sunlight. Close the container tightly after opening.'
const JAR = 'Store in a cool, dry place. Keep the container tightly closed after every use. Do not refrigerate.'

const facts = (per, energy, protein, carbs, sugar, added, fibre, sodium, fat, saturated, trans, more = []) => ({
  per,
  rows: [
    ['Energy', energy], ['Protein', protein], ['Carbohydrates', carbs], ['Total sugar', sugar], ['Added sugar', added],
    ['Dietary fibre', fibre], ['Sodium', sodium], ['Total fat', fat], ['Saturated fat', saturated], ['Trans fat', trans], ...more,
  ].filter(([, amount]) => amount),
})

const OATS = 'Cashew nuts, sesame, coconut, oats and milk'
const RAGI = {
  allergens: 'Wheat (gluten) and milk. May contain nuts',
  storage: COOL,
  nutrition: facts('150 g', '621 kcal', '9.9 g', '90.6 g', '27.9 g', '25.4 g', '9.5 g', '197 mg', '25.5 g', '15 g', '0.75 g'),
}
const CONFECTION = { allergens: 'Milk, almonds, cashew nuts and pistachios' }
const TRADITIONAL = {
  allergens: 'Soy, wheat (gluten), milk, sesame, almonds, cashew nuts, walnuts, Brazil nuts and macadamia nuts. May contain traces of other allergens',
  storage: JAR,
  howTo: 'Have one scoop directly with plenty of water, or stir it into 200 ml of warm milk or water. Good in smoothies, porridge, shakes and baking.',
  claims: ['Handmade', 'Plant based', 'High protein', 'No added sugar', 'No added flavours', 'No preservatives'],
  nutrition: facts('100 g', '500 kcal', '29.37 g', '39.65 g', '9.55 g', '0 g', '12.73 g', '20.27 mg', '25.14 g', '9.86 g', '0 g',
    [['Cholesterol', '0 mg'], ['Calcium', '52 mg'], ['Iron', '1.5 mg'], ['Magnesium', '42 mg'], ['Potassium', '150 mg']]),
}

export const LABELS = {
  'mini-wheat-cookies': {
    allergens: 'Wheat (gluten) and milk', storage: COOL, label: 'mini-wheat-cookies',
    nutrition: facts('150 g', '660 kcal', '13.5 g', '93 g', '33 g', '21 g', '5.3 g', '413 mg', '27.8 g', '16.5 g', '0 g'),
  },
  'mini-oats-cookies': {
    allergens: OATS, storage: COOL,
    nutrition: facts('150 g', '731 kcal', '18 g', '75.3 g', '32 g', '30.9 g', '8.7 g', '156 mg', '42.9 g', '17.3 g', '0 g'),
  },
  'oats-cookies': {
    allergens: OATS, storage: COOL,
    nutrition: facts('20 g', '97 kcal', '2.4 g', '10 g', '4.3 g', '4.1 g', '1.2 g', '21 mg', '5.7 g', '2.3 g', '0 g'),
  },
  'ragi-biscuits': { ...RAGI, label: 'ragi-biscuits' },
  'ragi-biscuits-mini': { ...RAGI, label: 'ragi-biscuits-mini' },
  'masala-biscuits': {
    allergens: 'Wheat (gluten), egg, milk, sesame and coconut', storage: COOL, label: 'masala-biscuits',
    nutrition: facts('20 g (1 biscuit)', '92 kcal', '1.8 g', '11 g', '2.9 g', '2.7 g', '0.6 g', '40 mg', '4.6 g', '2.7 g', null, [['Cholesterol', '5.8 mg']]),
  },
  'choco-butter-cookies': {
    allergens: 'Wheat (gluten) and milk. May contain traces of soy and nuts', storage: COOL, label: 'choco-butter-cookies',
    nutrition: facts('150 g', '855 kcal', '8.9 g', '99.6 g', '24.6 g', '23.8 g', '4.5 g', '185 mg', '42.9 g', '30.4 g', '0 g'),
  },
  'dark-confection': CONFECTION,
  'milky-confection': CONFECTION,
  'nutella-oats-bar': {
    allergens: 'Wheat (gluten), milk, hazelnuts, soy and oats. May contain traces of other nuts',
    storage: 'Store in a cool, dry place away from direct sunlight and moisture. Keep the package tightly sealed after opening.',
    bestBefore: '2 months', label: 'nutella-oats-bar',
    nutrition: facts('45 g', '235 kcal', '3.5 g', '21.1 g', '10.5 g', '10.4 g', '2 g', '14 mg', '15.7 g', '6.4 g', '0.5 g'),
  },
  'classic-granola-bar': {
    allergens: 'Milk, almonds, cashew nuts and pistachios',
    storage: 'Store in a cool, dry place away from direct sunlight and moisture. Once opened, keep refrigerated in an airtight container and eat soon.',
    bestBefore: '2 months, refrigerated', label: 'classic-granola-bar',
    nutrition: facts('45 g', '194 kcal', '3.7 g', '22.6 g', '12.6 g', '0 g', '3.3 g', '20 mg', '12.6 g', '4.5 g', '0.1 g'),
  },
  'signature-7': { allergens: 'Almonds and cashew nuts', storage: COOL, bestBefore: '6 months', label: 'signature-7' },
  'signature-7-250': { label: 'signature-7-250' },
  'protein-mix': {
    allergens: 'Wheat (gluten), milk, sesame, coconut, almonds, cashew nuts and pistachios. May contain traces of other allergens',
    storage: JAR,
    howTo: 'Have one 20 g scoop directly with plenty of water, or stir it into 200 ml of warm milk or water. Good in smoothies, porridge, shakes and baking.',
    claims: ['Plant based', 'Soy free', 'High protein', 'No added sugar', 'No added flavours', 'No preservatives'],
    nutrition: facts('20 g (1 scoop)', '108 kcal', '4 g', '10.1 g', '3.2 g', '0 g', '1.6 g', '6 mg', '5.6 g', '2 g', '0 g',
      [['Cholesterol', '2 mg'], ['Calcium', '52 mg'], ['Iron', '1.5 mg'], ['Magnesium', '42 mg'], ['Potassium', '150 mg']]),
  },
  'traditional-protein-mix': TRADITIONAL,
  'homemade-ghee': { allergens: 'Milk', storage: 'Store in a cool, dry and hygienic place, away from direct sunlight. Always use a clean, dry spoon.', label: 'homemade-ghee' },
}
