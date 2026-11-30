// Procedural SVG avatars: a blob body + eyes + mouth + accessory.
export const AVATAR_COLORS = [
  '#FF4D8D', '#FF7A45', '#FFB020', '#FFD23F', '#B6E85A', '#4CD97B', '#2EC4B6', '#3DDCFF', '#4F8BFF',
  '#7B61FF', '#B15CFF', '#E15CE8', '#FF6B6B', '#C08457', '#8D99AE', '#F7F7F2', '#3A3F58', '#00A6A6',
];
export const COUNTS = { color: AVATAR_COLORS.length, eyes: 10, mouth: 10, acc: 10 };

const EYES = [
  // 0 round
  `<circle cx="38" cy="44" r="6" fill="#fff"/><circle cx="62" cy="44" r="6" fill="#fff"/><circle cx="39" cy="45" r="3" fill="#1b1b2f"/><circle cx="63" cy="45" r="3" fill="#1b1b2f"/>`,
  // 1 happy arcs
  `<path d="M31 46 q7 -8 14 0 M55 46 q7 -8 14 0" stroke="#1b1b2f" stroke-width="4" fill="none" stroke-linecap="round"/>`,
  // 2 big shiny
  `<circle cx="37" cy="44" r="9" fill="#fff"/><circle cx="63" cy="44" r="9" fill="#fff"/><circle cx="38" cy="45" r="5" fill="#1b1b2f"/><circle cx="64" cy="45" r="5" fill="#1b1b2f"/><circle cx="40" cy="42" r="2" fill="#fff"/><circle cx="66" cy="42" r="2" fill="#fff"/>`,
  // 3 sleepy
  `<path d="M31 45 h13 M56 45 h13" stroke="#1b1b2f" stroke-width="4" stroke-linecap="round"/>`,
  // 4 wink
  `<circle cx="38" cy="44" r="6" fill="#fff"/><circle cx="39" cy="45" r="3" fill="#1b1b2f"/><path d="M55 45 q7 -7 14 0" stroke="#1b1b2f" stroke-width="4" fill="none" stroke-linecap="round"/>`,
  // 5 angry
  `<circle cx="38" cy="46" r="6" fill="#fff"/><circle cx="62" cy="46" r="6" fill="#fff"/><circle cx="39" cy="47" r="3" fill="#1b1b2f"/><circle cx="61" cy="47" r="3" fill="#1b1b2f"/><path d="M30 36 l14 5 M70 36 l-14 5" stroke="#1b1b2f" stroke-width="4" stroke-linecap="round"/>`,
  // 6 stars
  `<path d="M38 37 l2.5 5 5.5 .8 -4 3.9 1 5.5 -5 -2.6 -5 2.6 1 -5.5 -4 -3.9 5.5 -.8z M62 37 l2.5 5 5.5 .8 -4 3.9 1 5.5 -5 -2.6 -5 2.6 1 -5.5 -4 -3.9 5.5 -.8z" fill="#FFD23F" stroke="#1b1b2f" stroke-width="1.5"/>`,
  // 7 dots
  `<circle cx="38" cy="45" r="4" fill="#1b1b2f"/><circle cx="62" cy="45" r="4" fill="#1b1b2f"/>`,
  // 8 cyclops
  `<circle cx="50" cy="43" r="12" fill="#fff"/><circle cx="51" cy="44" r="6" fill="#1b1b2f"/><circle cx="54" cy="41" r="2" fill="#fff"/>`,
  // 9 hearts
  `<path d="M38 50 l-7 -7 a4 4 0 0 1 7 -4 a4 4 0 0 1 7 4z M62 50 l-7 -7 a4 4 0 0 1 7 -4 a4 4 0 0 1 7 4z" fill="#FF4D8D" stroke="#1b1b2f" stroke-width="1.5"/>`,
];

const MOUTHS = [
  `<path d="M38 62 q12 12 24 0" stroke="#1b1b2f" stroke-width="4" fill="none" stroke-linecap="round"/>`,
  `<path d="M36 60 q14 18 28 0 z" fill="#1b1b2f"/><path d="M42 66 q8 6 16 0" fill="#FF6B8B"/>`,
  `<circle cx="50" cy="65" r="5" fill="#1b1b2f"/>`,
  `<path d="M40 65 h20" stroke="#1b1b2f" stroke-width="4" stroke-linecap="round"/>`,
  `<path d="M38 68 q12 -10 24 0" stroke="#1b1b2f" stroke-width="4" fill="none" stroke-linecap="round"/>`,
  `<path d="M38 62 q12 12 24 0" stroke="#1b1b2f" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M52 66 q4 10 8 0" fill="#FF6B8B" stroke="#1b1b2f" stroke-width="2"/>`,
  `<path d="M38 64 l4 -4 4 4 4 -4 4 4 4 -4 4 4" stroke="#1b1b2f" stroke-width="3" fill="none" stroke-linejoin="round"/>`,
  `<path d="M40 61 q10 10 20 0" stroke="#1b1b2f" stroke-width="4" fill="none" stroke-linecap="round"/><rect x="45" y="63" width="4" height="5" fill="#fff"/><rect x="51" y="63" width="4" height="5" fill="#fff"/>`,
  `<ellipse cx="50" cy="66" rx="8" ry="6" fill="#1b1b2f"/>`,
  `<path d="M42 64 q8 -6 16 0" stroke="#1b1b2f" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="34" cy="58" r="4" fill="#FF8FB1" opacity=".7"/><circle cx="66" cy="58" r="4" fill="#FF8FB1" opacity=".7"/>`,
];

const ACCESSORIES = [
  '',
  // crown
  `<path d="M30 22 l8 10 12 -14 12 14 8 -10 -3 18 h-34z" fill="#FFD23F" stroke="#1b1b2f" stroke-width="2.5" stroke-linejoin="round"/>`,
  // party hat
  `<path d="M38 26 l12 -22 12 22z" fill="#3DDCFF" stroke="#1b1b2f" stroke-width="2.5" stroke-linejoin="round"/><circle cx="50" cy="4" r="4" fill="#FF4D8D"/>`,
  // glasses
  `<circle cx="38" cy="44" r="10" fill="none" stroke="#1b1b2f" stroke-width="3"/><circle cx="62" cy="44" r="10" fill="none" stroke="#1b1b2f" stroke-width="3"/><path d="M48 44 h4" stroke="#1b1b2f" stroke-width="3"/>`,
  // bow
  `<path d="M50 24 l-14 -8 v16z M50 24 l14 -8 v16z" fill="#FF4D8D" stroke="#1b1b2f" stroke-width="2.5" stroke-linejoin="round"/><circle cx="50" cy="24" r="4" fill="#FF4D8D" stroke="#1b1b2f" stroke-width="2.5"/>`,
  // headphones
  `<path d="M18 50 q0 -38 32 -38 q32 0 32 38" fill="none" stroke="#1b1b2f" stroke-width="5"/><rect x="12" y="44" width="12" height="20" rx="5" fill="#7B61FF" stroke="#1b1b2f" stroke-width="2.5"/><rect x="76" y="44" width="12" height="20" rx="5" fill="#7B61FF" stroke="#1b1b2f" stroke-width="2.5"/>`,
  // beanie
  `<path d="M22 34 q28 -36 56 0z" fill="#FF7A45" stroke="#1b1b2f" stroke-width="2.5"/><rect x="20" y="30" width="60" height="8" rx="4" fill="#FFD23F" stroke="#1b1b2f" stroke-width="2.5"/><circle cx="50" cy="8" r="5" fill="#fff" stroke="#1b1b2f" stroke-width="2"/>`,
  // halo
  `<ellipse cx="50" cy="12" rx="18" ry="5" fill="none" stroke="#FFD23F" stroke-width="4"/>`,
  // antenna
  `<path d="M50 20 v-12" stroke="#1b1b2f" stroke-width="3"/><circle cx="50" cy="7" r="5" fill="#B6E85A" stroke="#1b1b2f" stroke-width="2"/>`,
  // mustache
  `<path d="M36 58 q7 -6 14 0 q7 -6 14 0 q-7 6 -14 1 q-7 5 -14 -1z" fill="#1b1b2f"/>`,
];

export function avatarSVG(a = {}, size = 48) {
  const color = AVATAR_COLORS[a.color % AVATAR_COLORS.length] || AVATAR_COLORS[0];
  return `<svg class="avatar-svg" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">
    <path d="M50 14 C78 14 88 34 88 56 C88 80 72 92 50 92 C28 92 12 80 12 56 C12 34 22 14 50 14Z" fill="${color}" stroke="#1b1b2f" stroke-width="3"/>
    <path d="M26 38 q6 -14 20 -18" stroke="#fff" stroke-opacity=".35" stroke-width="5" fill="none" stroke-linecap="round"/>
    ${EYES[a.eyes % EYES.length] || ''}${MOUTHS[a.mouth % MOUTHS.length] || ''}${ACCESSORIES[a.acc % ACCESSORIES.length] || ''}
  </svg>`;
}

export function randomAvatar() {
  return {
    color: Math.floor(Math.random() * COUNTS.color),
    eyes: Math.floor(Math.random() * COUNTS.eyes),
    mouth: Math.floor(Math.random() * COUNTS.mouth),
    acc: Math.floor(Math.random() * COUNTS.acc),
  };
}
