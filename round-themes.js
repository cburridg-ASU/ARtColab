const modelCatalog = require("./public/model-catalog.json");

const themes = [
  {
    name: "Space and imagination",
    prompts: [
      "Build something that's out of this world.",
      "Create a place visitors from another planet might call home.",
      "Imagine a machine that can travel through space.",
      "Build a monument to a world no one has discovered yet.",
      "Create something you might find in a dream about the future.",
    ],
    models: [
      "Building (Red)", "Meeple (Blue)", "D20 (Blue)", "Pawn (Yellow)",
      "Flag (Green)", "Hourglass", "Gold Coin", "Tall Container",
      "Bomb (Red)", "Heart (Green)", "Diamond (Blue)", "Hoop (Blue)",
      "Cone (Green)", "Sign", "Structure", "Spring", "Floor Lamp",
      "Lantern", "Magnifying Glass", "Long Table",
    ],
  },
  {
    name: "Sea and exploration",
    prompts: [
      "Create something that reminds you of the sea.",
      "Build a place where a sea explorer might rest.",
      "Imagine a treasure waiting at the bottom of the ocean.",
      "Create a scene inspired by a journey across the water.",
      "Build something that could wash up on a mysterious shore.",
    ],
    models: [
      "Building (Red)", "Meeple (Blue)", "D20 (Blue)", "Pawn (Yellow)",
      "Flag (Green)", "Hourglass", "Gold Coin", "Tall Container",
      "Diamond (Blue)", "Hoop (Blue)", "Cone (Green)", "Sign", "Structure",
      "Lantern", "Rolled Map", "Magnifying Glass", "Rope Bundle", "Long Table",
      "Striped Rug", "Book Set",
    ],
  },
  {
    name: "Home and community",
    prompts: [
      "Build a cozy place for someone unexpected.",
      "Create a room that tells a story about its owner.",
      "Make a gathering place for an imaginary community.",
      "Build a home for a creature you've invented.",
      "Create a place where you'd love to spend a rainy day.",
    ],
    models: [
      "Building (Red)", "Meeple (Blue)", "Pawn (Yellow)", "Flag (Green)",
      "Hourglass", "Tall Container", "Armchair", "Couch", "Cactus",
      "Single Bed", "Floor Lamp", "Book Set", "Striped Rug", "Long Table",
      "Heart (Green)", "Diamond (Blue)", "Sign", "Structure", "Lantern",
      "Torch", "Rope Bundle",
    ],
  },
  {
    name: "Adventure and discovery",
    prompts: [
      "Build a place where an adventure begins.",
      "Create a mysterious treasure and a place to hide it.",
      "Imagine a landmark on a journey through a magical land.",
      "Make something an explorer would be excited to discover.",
      "Build a scene from a story that hasn't been written yet.",
    ],
    models: [
      "Building (Red)", "Meeple (Blue)", "D20 (Blue)", "Pawn (Yellow)",
      "Flag (Green)", "Hourglass", "Gold Coin", "Tall Container", "Bomb (Red)",
      "Diamond (Blue)", "Hoop (Blue)", "Sign", "Structure", "Cactus",
      "Book Set", "Lantern", "Axe", "Rolled Map", "Anvil", "Hammer",
      "Magnifying Glass", "Torch", "Rope Bundle",
    ],
  },
];

const indexesByName = new Map(modelCatalog.map((model, index) => [model.name, index]));

module.exports = themes.map(({ name, prompts, models }) => {
  const modelIndexes = models.map((modelName) => {
    if (!indexesByName.has(modelName)) throw new Error(`Unknown themed model: ${modelName}`);
    return indexesByName.get(modelName);
  });
  if (!prompts.length || modelIndexes.length < 10 || new Set(modelIndexes).size !== modelIndexes.length) {
    throw new Error(`Theme "${name}" needs prompts and at least 10 distinct models.`);
  }
  return { name, prompts, modelIndexes };
});
