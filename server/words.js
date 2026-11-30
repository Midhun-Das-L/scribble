'use strict';

const CATEGORIES = {
  general: {
    label: 'Everything',
    words: [], // filled below with all other categories
  },
  animals: {
    label: 'Animals',
    words: [
      'cat', 'dog', 'elephant', 'giraffe', 'penguin', 'octopus', 'kangaroo', 'dolphin', 'butterfly', 'snail',
      'turtle', 'owl', 'shark', 'zebra', 'lion', 'monkey', 'crocodile', 'flamingo', 'hedgehog', 'jellyfish',
      'camel', 'peacock', 'spider', 'bat', 'squirrel', 'rabbit', 'frog', 'koala', 'panda', 'whale',
      'snake', 'parrot', 'chicken', 'cow', 'pig', 'horse', 'sheep', 'bee', 'ladybug', 'seahorse',
      'polar bear', 'goldfish', 'crab', 'lobster', 'deer', 'fox', 'wolf', 'raccoon', 'sloth', 'unicorn',
    ],
  },
  food: {
    label: 'Food',
    words: [
      'pizza', 'hamburger', 'banana', 'ice cream', 'sushi', 'taco', 'pancake', 'donut', 'popcorn', 'watermelon',
      'cheese', 'spaghetti', 'hot dog', 'cupcake', 'pineapple', 'carrot', 'broccoli', 'sandwich', 'french fries', 'egg',
      'cookie', 'cake', 'apple', 'grapes', 'cherry', 'lemon', 'strawberry', 'corn', 'mushroom', 'pretzel',
      'burrito', 'noodles', 'croissant', 'coffee', 'milkshake', 'avocado', 'chili pepper', 'onion', 'bread', 'lollipop',
    ],
  },
  objects: {
    label: 'Objects',
    words: [
      'umbrella', 'scissors', 'guitar', 'lamp', 'clock', 'camera', 'headphones', 'backpack', 'bicycle', 'key',
      'ladder', 'toothbrush', 'candle', 'glasses', 'hammer', 'kite', 'balloon', 'anchor', 'trophy', 'telescope',
      'chair', 'piano', 'book', 'pencil', 'envelope', 'magnet', 'light bulb', 'crown', 'compass', 'skateboard',
      'violin', 'microscope', 'helmet', 'sock', 'wallet', 'mirror', 'bucket', 'fork', 'spoon', 'teapot',
    ],
  },
  actions: {
    label: 'Actions',
    words: [
      'swimming', 'dancing', 'sleeping', 'cooking', 'jumping', 'running', 'fishing', 'singing', 'painting', 'reading',
      'climbing', 'skiing', 'surfing', 'juggling', 'sneezing', 'crying', 'laughing', 'yawning', 'waving', 'flying',
      'driving', 'skating', 'boxing', 'bowling', 'camping', 'gardening', 'knitting', 'diving', 'hugging', 'whispering',
    ],
  },
  places: {
    label: 'Places',
    words: [
      'beach', 'castle', 'volcano', 'island', 'desert', 'library', 'hospital', 'airport', 'pyramid', 'lighthouse',
      'waterfall', 'school', 'farm', 'jungle', 'igloo', 'bridge', 'museum', 'stadium', 'circus', 'zoo',
      'mountain', 'cave', 'restaurant', 'playground', 'space station', 'bakery', 'swimming pool', 'tent', 'windmill', 'treehouse',
    ],
  },
  tech: {
    label: 'Tech',
    words: [
      'robot', 'laptop', 'keyboard', 'mouse', 'smartphone', 'satellite', 'rocket', 'drone', 'battery', 'printer',
      'wifi', 'cloud', 'bug', 'server', 'joystick', 'virtual reality', 'television', 'microphone', 'speaker', 'calculator',
      'usb', 'email', 'password', 'emoji', 'charger', 'smartwatch', 'hard drive', 'antenna', 'webcam', 'firewall',
    ],
  },
};

CATEGORIES.general.words = Array.from(
  new Set(
    Object.entries(CATEGORIES)
      .filter(([k]) => k !== 'general')
      .flatMap(([, c]) => c.words)
  )
);

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Pick `count` distinct words not in `used`. */
function pickWords({ category = 'general', customWords = [], customOnly = false, count = 3, used = new Set() }) {
  const base = customOnly && customWords.length >= count ? [] : (CATEGORIES[category] || CATEGORIES.general).words;
  let pool = Array.from(new Set([...base, ...customWords]));
  let fresh = pool.filter((w) => !used.has(w));
  if (fresh.length < count) fresh = pool; // recycle when exhausted
  return shuffle(fresh).slice(0, count);
}

function listCategories() {
  return Object.entries(CATEGORIES).map(([id, c]) => ({ id, label: c.label, count: c.words.length }));
}

module.exports = { CATEGORIES, pickWords, listCategories };
