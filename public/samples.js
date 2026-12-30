const place = (name, kind, city, country, lat, lng) => ({ name, kind, address: '', city, country, lat, lng, exact: true });
const D = (rows) => rows.map(([name, value]) => ({ name, value }));
const I = (rows) => rows.map(([qty, unit, name]) => ({ name, qty, unit }));

export const SAMPLES = [
  { list: 'recipes', title: 'Berry granola bowl', summary: 'A big-batch breakfast that is better than the boxed kind.', tip: 'Keeps for about two weeks in an airtight jar.',
    recipe: { minutes: 35, servings: 4, difficulty: 'Easy',
      ingredients: I([[2, 'cups', 'Rolled oats'], [0.5, 'cup', 'Almonds, chopped'], [3, 'tbsp', 'Maple syrup'], [2, 'tbsp', 'Coconut oil'], [1, 'tsp', 'Cinnamon'], [200, 'g', 'Greek yogurt'], [150, 'g', 'Raspberries and blueberries']]),
      steps: ['Heat the oven to 160°C (320°F) and line a tray.', 'Warm the syrup and oil, then stir through the oats, almonds and cinnamon.', 'Bake for 25 minutes, stirring once, until golden.', 'Cool completely so it crisps, then serve over yogurt with the berries.'] } },
  { list: 'hotels', title: 'Rifugio Lagazuoi', summary: 'A mountain hut with a sunrise terrace high in the Dolomites.', places: [place('Rifugio Lagazuoi', 'Mountain hut', "Cortina d'Ampezzo", 'Italy', 46.5278, 12.0083)] },
  { list: 'outfits', title: 'Linen layers for a hot city', summary: 'Loose, pale and easy to pack.', details: D([['Oversized linen shirt', 'White'], ['Wide-leg trousers', 'Sand'], ['Leather sandals', 'Tan'], ['Canvas tote', 'Navy']]) },
  { list: 'restaurants', title: 'Time Out Market', summary: 'One hall, dozens of kitchens, good for a group that can’t agree.', places: [place('Time Out Market', 'Food hall', 'Lisbon', 'Portugal', 38.7069, -9.1459)] },
  { list: 'music', title: 'Slow Sunday songs', summary: 'Three warm ones for the first coffee.', details: D([['Lovely Day', 'Bill Withers'], ['Feeling Good', 'Nina Simone'], ['White Gloves', 'Khruangbin']]) },
  { list: 'places', title: 'Fushimi Inari at dawn', summary: 'Thousands of red gates up a forested hill.', tip: 'Go early: the lower gates get crowded.', places: [place('Fushimi Inari Taisha', 'Shrine', 'Kyoto', 'Japan', 34.9671, 135.7727)] },
  { list: 'recipes', title: 'Lemon and chickpea pasta', summary: 'A cupboard dinner in the time it takes to boil water.',
    recipe: { minutes: 20, servings: 2, difficulty: 'Easy',
      ingredients: I([[200, 'g', 'Short pasta'], [1, 'can', 'Chickpeas, drained'], [2, 'cloves', 'Garlic, sliced'], [1, '', 'Lemon, zest and juice'], [3, 'tbsp', 'Olive oil'], [30, 'g', 'Parmesan, grated']]),
      steps: ['Boil the pasta, keeping a cup of its water.', 'Fry the garlic and chickpeas in the oil until the edges crisp.', 'Toss in the pasta, lemon and a splash of the water.', 'Finish with the parmesan.'] } },
  { list: 'restaurants', title: 'Borough Market lunch', summary: 'Graze from stall to stall by the river.', places: [place('Borough Market', 'Food market', 'London', 'United Kingdom', 51.5055, -0.091)] },
  { list: 'places', title: 'Jardin Majorelle', summary: 'Cobalt walls and cactus beds.', places: [place('Jardin Majorelle', 'Garden', 'Marrakech', 'Morocco', 31.6417, -8.0033)] },
];
