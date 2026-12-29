// The playing cards and the squeeze. Every face is drawn here, in units of a 250 x 350 card.
// A card at rest is plain SVG. While it is peeled, the lifted flap is painted on a canvas.
import { RANKS, SUITS } from './core/baccarat.js';

const W = 250, H = 350;
const RED = '#D9342B', INK = '#231B22', PAPER = '#FFFBF1', CREAM = '#FFF3D6', BROWN = '#2A1C15', HORN = '#F3DDAE', AMBER = '#FFC23D', PINK = '#F0887A';
const NAMES = ['Ace', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King'];
const isRed = (suit) => suit === 'hearts' || suit === 'diamonds';

// --- shapes ------------------------------------------------------------------------------
/** The suits, 100 high around 0,0. */
const PIPS = {
  spades: 'M0-49C7-34 45-13 45 13 45 28 34 37 22 37 13 37 7 33 4 27 5 37 9 45 17 49H-17C-9 45-5 37-4 27-7 33-13 37-22 37-34 37-45 28-45 13-45-13-7-34 0-49Z',
  hearts: 'M0 47C-7 32-46 8-46-18-46-35-34-46-21-46-11-46-3-40 0-30 3-40 11-46 21-46 34-46 46-35 46-18 46 8 7 32 0 47Z',
  clubs: 'M0-48A22 22 0 0 1 17-12 22.500 22.500 0 1 1 5 21C6 34 9 44 17 49H-17C-9 44-6 34-5 21A22.500 22.500 0 1 1-17-12 22 22 0 0 1 0-48Z',
  diamonds: 'M0-50C8-32 22-13 38 0 22 13 8 32 0 50-8 32-22 13-38 0-22-13-8-32 0-50Z',
};
/** Rank letters as [width, outline], 100 high: Anybody, narrow and heavy. Outlines, because a picture inside a canvas cannot use the page's fonts. */
const GLYPHS = {
  A: [83, 'M0 100H29L33 77H50L54 100H83L63 0H20ZM36 58 41 18H42L48 58Z'],
  2: [72, 'M0 100H72V80H31Q31 78 35 75Q39 72 47 65Q58 57 65 49Q72 41 72 30Q72 21 68 10Q64 -1 37 -1Q10 -1 5 11Q0 23 0 33H29Q29 24 31 21Q33 19 37 19Q40 19 42 21Q43 23 43 30Q43 35 41 39Q38 42 26 50Q13 58 7 66Q0 74 0 84Z'],
  3: [73, 'M36 101Q64 101 68 92Q73 82 73 71Q73 64 70 57Q67 50 55 50Q67 49 70 42Q73 35 73 28Q73 18 68 8Q64 -1 36 -1Q10 -1 5 11Q0 23 0 35H28Q28 23 30 21Q32 19 36 19Q40 19 42 21Q44 22 44 34Q44 38 41 39Q39 41 32 41V59Q39 59 41 61Q44 62 44 67Q44 78 42 79Q40 81 36 81Q33 81 31 79Q28 77 28 66H0Q0 78 5 90Q10 101 36 101Z'],
  4: [76, 'M38 100H67V80H76V61H67V0H22L0 61V80H38ZM28 61 38 20H38V61Z'],
  5: [72, 'M35 101Q62 101 67 90Q72 79 72 65Q72 52 68 42Q64 32 48 32Q35 32 25 38Q15 44 14 57L28 58Q29 55 31 53Q32 51 36 51Q40 51 41 53Q43 55 43 65Q43 77 41 79Q40 81 36 81Q32 81 30 80Q29 78 28 67H0Q0 78 5 90Q10 101 35 101ZM0 58H28V20H70V0H0Z'],
  6: [72, 'M35 101Q63 101 68 89Q72 78 72 65Q72 52 68 42Q65 33 48 33Q34 33 25 40Q15 48 15 54L28 59Q29 56 31 53Q33 51 37 51Q40 51 42 53Q44 55 44 67Q44 77 42 79Q40 81 37 81Q33 81 31 79Q29 76 29 56Q29 26 31 22Q33 19 37 19Q40 19 41 21Q43 23 43 29H71Q71 21 67 10Q63 -1 37 -1Q9 -1 5 13Q0 27 0 51Q0 74 4 88Q8 101 35 101Z'],
  7: [67, 'M13 100H44Q44 80 50 59Q56 38 67 20V0H0V20H37L37 20Q26 37 19 58Q13 80 13 100Z'],
  8: [71, 'M36 101Q61 101 66 90Q71 78 71 66Q71 53 62 47Q52 40 36 40Q20 40 10 47Q0 53 0 66Q0 78 5 90Q9 101 36 101ZM36 81Q32 81 30 79Q28 77 28 69Q28 60 30 58Q32 56 36 56Q39 56 41 58Q43 60 43 69Q43 77 41 79Q40 81 36 81ZM36 53Q52 53 61 48Q71 42 71 29Q71 20 66 10Q61 -1 36 -1Q10 -1 5 10Q1 20 1 29Q1 42 10 48Q20 53 36 53ZM36 38Q32 38 30 36Q29 34 29 27Q29 23 30 21Q32 19 36 19Q39 19 41 21Q43 23 43 27Q43 34 41 36Q39 38 36 38Z'],
  9: [73, 'M35 101Q63 101 68 86Q73 71 73 49Q73 28 68 14Q64 -1 38 -1Q9 -1 5 10Q0 21 0 33Q0 45 4 56Q8 67 25 67Q39 67 48 60Q57 52 58 46L44 41Q44 45 42 47Q40 49 36 49Q32 49 30 47Q29 45 29 33Q29 23 30 21Q32 19 36 19Q40 19 42 21Q44 24 44 45Q44 74 42 78Q40 81 35 81Q32 81 31 79Q30 78 30 72H1Q1 78 5 90Q9 101 35 101Z'],
  J: [75, 'M38 101Q57 101 66 95Q75 89 75 76V0H47V71Q47 76 45 78Q43 81 38 81Q32 81 30 78Q29 76 29 70V56H0V75Q0 88 10 95Q19 101 38 101Z'],
  Q: [80, 'M58 119 79 109 63 82 42 91ZM40 101Q68 101 74 89Q80 76 80 50Q80 24 74 11Q68 -1 40 -1Q12 -1 6 11Q0 23 0 50Q0 76 6 89Q12 101 40 101ZM40 81Q35 81 32 77Q29 74 29 50Q29 25 32 22Q35 19 40 19Q45 19 48 22Q51 25 51 50Q51 74 48 77Q45 81 40 81Z'],
  K: [77, 'M0 100H29V59L46 100H77L54 50L77 0H46L29 42V0H0Z'],
  10: [101, 'M2 100H45V82H35V0H14L0 7V25L11 20V82H2ZM76 101Q89 101 95 96Q101 91 101 81V20Q101 9 95 4Q89 -1 76 -1Q62 -1 56 4Q50 9 50 20V81Q50 91 56 96Q62 101 76 101ZM76 83Q75 83 75 82Q75 81 75 78V22Q75 19 75 18Q75 17 76 17Q76 17 76 18Q77 19 77 22V78Q77 81 76 82Q76 83 76 83Z'],
};
const path = (d, fill, more = '') => `<path d="${d}" fill="${fill}"${more}/>`;
const line = (d, color, width = 3.5, more = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${more}/>`;
const oval = (x, y, rx, ry, fill, turn = 0) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"${turn ? ` transform="rotate(${turn} ${x} ${y})"` : ''}/>`;
const both = (s) => `${s}<g transform="scale(-1 1)">${s}</g>`;
const ends = (s, x = 0, y = 0) => `${s}<g transform="rotate(180 ${x} ${y})">${s}</g>`;
const pip = (suit, x, y, size, fill, down) => path(PIPS[suit], fill, ` transform="translate(${x} ${y})scale(${(down ? -1 : 1) * size / 100})"`);
const letter = (rank, x, y, size, fill) => {
  const [w, d] = GLYPHS[RANKS[rank]], k = size / 100, kx = rank === 9 ? k * 0.84 : k;
  return path(d, fill, ` transform="translate(${x - w * kx / 2} ${y})scale(${kx} ${k})"`);
};

// --- number cards ------------------------------------------------------------------------
const [L, C, R] = [71, 125, 179], TOP = 50;
const rows = (...ys) => ys.flatMap((y) => [[L, y], [R, y]]);
/** Where the pips are on ace to ten. Past the middle they stand on their heads. */
const SPOTS = [
  [], [[C, TOP], [C, H - TOP]], [[C, TOP], [C, 175], [C, H - TOP]], rows(TOP, H - TOP), [...rows(TOP, H - TOP), [C, 175]],
  rows(TOP, 175, H - TOP), [...rows(TOP, 175, H - TOP), [C, 113]], [...rows(TOP, 175, H - TOP), [C, 113], [C, 237]],
  [...rows(TOP, 133, 217, H - TOP), [C, 175]], [...rows(TOP, 133, 217, H - TOP), [C, 98], [C, 252]],
];

// --- the court: a zero in baccarat, so they are all asleep -------------------------------
// One half of the card, with 0,0 in the middle of it. The frame is 154 x 306.
const eyes = (x, y, w, color) => both(line(`M${x - w} ${y}q${w} ${w * 1.1} ${w * 2} 0`, color, 3.8));
const calf = (ink) => both(oval(47, -84, 19, 11, '#A65A2E', 24) + oval(48, -83, 12, 6, PINK, 24))
  + path('M-40-30V-80C-40-106-24-118 0-118S40-106 40-80V-30Z', '#D08A4E') + path('M-9-116C-7-98-14-82-22-68H22C14-82 7-98 9-116Z', CREAM)
  + oval(0, -61, 31, 20, CREAM) + both(oval(10, -68, 3.6, 2.6, BROWN) + oval(33, -71, 8, 5.5, PINK)) + line('M-7-54q7 6 14 0', BROWN, 3) + eyes(23, -85, 8, BROWN)
  + path('M36-103C36-132 14-147-12-145-38-143-56-131-63-112-52-122-42-119-36-106Z', ink)
  + path('M25-126C19-133 11-138 2-141L-3-114 14-112ZM-18-145-28-142C-32-133-32-121-28-110L-14-112C-19-123-21-133-18-145Z', CREAM)
  + line('M36-102C20-114-16-116-36-105', CREAM, 12) + oval(-63, -106, 9.5, 9.5, CREAM);
const PUFFS = [[-34, -58, 20], [-42, -80, 19], [-34, -102, 18], [-17, -116, 17], [5, -119, 17], [25, -110, 18], [39, -92, 18], [42, -70, 19], [34, -52, 18]];
const ewe = (ink) => PUFFS.map(([x, y, r]) => oval(x, y, r + 2.5, r + 2.5, '#DCC6A0')).join('') + PUFFS.map(([x, y, r]) => oval(x, y, r, r, '#FFFAEE')).join('') + oval(0, -82, 36, 36, '#FFFAEE')
  + both(line('M46-66c-9-3-14 7-6 10s13-9 3-17M36-103c-8-2-12 6-5 8s11-7 3-14', '#DCC6A0', 2.6))
  + both(oval(37, -82, 17, 8.5, '#5A372A', 28) + oval(38, -81, 10, 4.5, PINK, 28)) + path('M-24-90C-24-106 24-106 24-90 26-72 18-44 0-44S-26-72-24-90Z', '#5A372A')
  + both(oval(16, -95, 13, 10, '#FFFAEE') + oval(0, -100, 12, 11, '#FFFAEE') + oval(16, -66, 6, 4.2, PINK) + line('M5-78q7 8 14 0M8-75l-2 4M12-73.500v4.500M16-75l2 4', CREAM, 2.8))
  + line('M-5-56q5 5 5 5t5-5M0-51v3', CREAM, 2.6)
  + path('M-27-110C-26-120-30-126-34-132-24-130-19-128-14-122-10-130-5-138 0-146 5-138 10-130 14-122 19-128 24-130 34-132 30-126 26-120 27-110 10-116-10-116-27-110Z', AMBER) + oval(0, -124, 4.8, 6, ink) + both(oval(18, -118, 2.6, 2.6, CREAM));
const bull = (ink) => `<g transform="translate(0 -3)scale(.93)">${both(path('M26-104C44-104 57-112 56-140 74-126 77-88 34-84Z', '#FFCF85') + path('M56-140C73-127 75-112 70-103 65-108 60-111 54-113 57-120 58-129 56-140Z', BROWN))
  + both(oval(46, -78, 16, 9.5, '#6B3420', 22) + oval(47, -77, 10, 5, PINK, 22)) + path('M-41-25V-84C-41-108-22-116 0-116S41-108 41-84V-25Z', '#8F4526')
  + both(line('M12-92q9-6 19 0', '#5B2B1A', 5)) + oval(0, -60, 35, 22, CREAM) + both(oval(12, -68, 4.2, 3, BROWN) + oval(33, -76, 8, 5, PINK)) + line('M-6-64C-11-50 11-50 6-64', AMBER, 4) + eyes(21, -83, 8.5, BROWN)
  + both(oval(9, -106, 10, 9, '#5B2B1A')) + oval(0, -101, 9, 9, '#5B2B1A')
  + `<g transform="rotate(7 0 -112)">${path('M-28-112-33-143-16-129 0-148 16-129 33-143 28-112C10-107-10-107-28-112Z', AMBER) + line('M-26-115C-10-110 10-110 26-115', ink, 4) + oval(0, -148, 4, 4, ink) + both(oval(33, -143, 3.6, 3.6, ink)) + oval(0, -126, 4.5, 5.5, CREAM)}</g>`}</g>`;
const SLEEPERS = [[calf, '#D08A4E', 'M52-128h9l-9 10h9M65-144h7l-7 8h7'], [ewe, '#5A372A', 'M52-128h9l-9 10h9M65-144h7l-7 8h7'], [bull, '#8F4526', 'M66-147h7l-7 8h7M58-61h8l-8 9h8']];
const hooves = (fur) => both(oval(27, -36, 11, 15, fur, -14) + path('M16-37C16-48 37-48 38-38 38-28 18-26 16-37Z', BROWN));
const HEM = 'M-80-16C-60-18-46-40-14-44 20-48 46-44 80-46';
function court(rank, suit, stroke = 2.5) {
  const red = isRed(suit), ink = red ? RED : INK, [animal, fur, zzz] = SLEEPERS[rank - 10], spot = red ? '#FFB9A0' : '#C08F35';
  const pillow = path('M-70-126C-40-115 40-115 70-126 64-98 64-68 72-10H-72C-64-68-64-98-70-126Z', red ? '#F9C9B2' : '#D9CBB2') + line('M-62-118C-57-93-57-68-63-38M62-118C57-93 57-68 63-38', red ? '#EFAE93' : '#C2B192', 2.5);
  return `<rect x="48" y="22" width="154" height="306" rx="6" fill="${red ? '#FFF0E2' : '#F4ECDC'}"/><svg x="48" y="22" width="154" height="306" viewBox="-77 -153 154 306">`
    + ends(pillow + animal(ink) + line(zzz, ink, 2.8)) + path(`${HEM}V16C60 18 46 40 14 44-20 48-46 44-80 46Z`, ink)
    + ends([[-60, 14], [-27, -7], [7, -21]].map(([x, y]) => pip(suit, x, y, 19, spot)).join(''))
    + ends(line(HEM, CREAM, 11) + line(HEM, '#C9A877', 1.6, ' stroke-dasharray="4 6"') + hooves(fur))
    + `</svg><rect x="48" y="22" width="154" height="306" rx="6" fill="none" stroke="${ink}" stroke-width="${stroke}"/>`;
}

// --- whole cards -------------------------------------------------------------------------
const sheet = (inside, more = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"${more}>${inside}</svg>`;
const paper = `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="17" fill="${PAPER}" stroke="#D9C8A8" stroke-width="2"/>`;

/** The face. `index` false leaves out the corners, for the squeeze. */
export function face({ rank, suit: s }, index = true, more = '') {
  const suit = SUITS[s], ink = isRed(suit) ? RED : INK;
  const middle = rank > 9 ? court(rank, suit) : rank ? SPOTS[rank].map(([x, y]) => pip(suit, x, y, 47, ink, y > 176)).join('') : pip(suit, C, 175, 72, ink);
  return sheet(paper + middle + (index ? ends(letter(rank, 26, 16, 46, ink) + pip(suit, 26, 87, 30, ink), C, 175) : ''), more);
}

/** The face of a very small card: a big letter, a big suit, and only the head of a sleeper. */
export function smallFace({ rank, suit: s }, more = '') {
  const suit = SUITS[s], ink = isRed(suit) ? RED : INK;
  if (rank < 10) return sheet(paper + letter(rank, rank === 9 ? 72 : 62, 26, 124, ink) + pip(suit, 158, 246, 150, ink), more);
  const [animal, fur] = SLEEPERS[rank - 10];
  return sheet(paper + letter(rank, 58, 22, 108, ink) + pip(suit, 184, 76, 92, ink)
    + `<svg x="4" y="152" width="242" height="194" viewBox="-91 -147 182 146">${animal(ink) + path('M-91-14C-60-18-46-40-14-44 20-48 50-44 91-46V-14Q91-2 79-2H-79Q-91-2-91-14Z', ink) + line('M-91-14C-60-18-46-40-14-44 20-48 50-44 91-46', CREAM, 11) + hooves(fur)}</svg>`, more);
}

// --- the back ----------------------------------------------------------------------------
// A ram's horn and a bull's horn, twisted round each other. Each is thick in the middle and the same
// at both ends, so the back never tells which way up the card lies. One half of each, from 0,0 out.
const RAM_HORN = 'M11 11C15.5 6.5 18.5 4 23.5 0 28.5-4 33.5-8 39-15 44.5-22 46.5-40 42-48 38-56.5 33-61 29.5-65 25.5-69.5 23.5-72 21.5-77 19.5-81.5 18-86 17-91 16.5-96 17.5-97.5 18-106 18.5-114.5 15.5-123.5 11.5-130.5 8-137 2.5-143.5-4-148-10-152.5-18-156-25.5-157-33-158-41.5-157.5-48.5-154.5-56-152-62.5-147.5-67.5-141.5-72.5-135.5-75.5-127.5-76.5-120-77.5-112.5-76-104.5-72-98-68.5-91-62-85.5-54.5-83-47.5-80.5-39.5-80.5-32.5-84-25.5-87-20-94-19-101.5-17.5-108.5-22.5-116.5-27-120.5L-31-116C-27-111.5-26-108-27-103-28.5-98.5-32-95.5-36.5-94-41-92.5-46-93-50-95-54-97-57-100.5-59-104.5-60.5-108.5-61-113-60-117.5-59-122-57-126-53.5-129-50.5-132.5-46.5-134.5-42.5-135.5-38-136.5-33.5-136.5-29.5-135.5-25-134.5-21.5-132.5-18-129.5-14.5-126.5-12-123-10.5-119-8.5-115-7.5-112-8-108.5-8.5-104.5-10.5-94.5-9.5-87-9-80-7-72.5-4.5-66-2-59.5 3-51.5 7-46.5 11-41.5 14.5-37 15.5-34.5 17-31.5 17-36 15-33.5 13.5-31.5 9-27.5 4-24-0.5-20-6.5-15.5-11-11Z';
const RIDGES = 'M13-111.5Q4.5-115-2.5-110.5M4-134Q-4.5-133-8-125.5M-14.5-149Q-21-144.5-20.5-137M-38-153Q-41.5-146-37-140.5M-59.5-144Q-59-137-52.5-135M-72.5-124Q-68.5-119-62.5-121.5M-70.5-101Q-64.5-99.5-62-104.5M-53.5-85.5Q-48.5-87.5-50.5-92.5M-31-87Q-29-92-34-92.5';
const BULL_HORN = 'M11-11C6.5-16-0.5-21-5-25-10-29-14.5-33.5-15.5-35-16.5-36.5-16-34.5-14-38-12-42-8.5-46.5-5-51-1-55 2-58 6.5-60.5 11-63 17-65.5 23.5-68.5 30-71.5 35-74.5 40.5-77.5 46.5-80 53.5-83 60-88 66.5-92.5 71.5-98 76-104 80.5-110.5 84.5-117.5 85.5-126 86.5-134 83.5-141.5 81-148 78.5-154 74.5-160 72-166L72-166C72-159 73-152.5 73.5-146 74-139.5 74.5-133.5 72.5-129 70.5-124.5 66.5-120 62.5-116.5 58-112.5 53-109 48.5-107 44-104.5 38-103 31.5-101 25-99 18.5-96 12.5-94 7-92 0-89.5-7-86.5-14-83-21.5-77-26.5-71.5-32-66.5-37-61-41.5-53-45.5-45-48.5-28.5-42.5-19-36.5-9-30.5-5-25-0.5-19.5 3.5-16 6.5-11 11Z';
/** The middle of the bull's horn again, to lay it over the ram's: its two sides, and the whole piece. */
const OVER = ['M38.5 13.5C33 7 28 3 23.5-0.5 18.5-4.5 15.5-7 11-11 7-15.5 1-20-3.5-24-8-27.5-12.5-31-14.5-33.5M14.5 33.5C12.5 31 8 27.5 3.5 24-1 20-7 15.5-11 11-15.5 7-18.5 4.5-23.5 0.5-28-3-33-7-38.5-13.5', 'M42.5 19C36.5 9 30.5 5 25 0.5 19.5-3.5 16-6.5 11-11 6.5-16-0.5-21-5-25-10-29-14.5-33.5-15.5-35L-42.5-19C-36.5-9-30.5-5-25-0.5-19.5 3.5-16 6.5-11 11-6.5 16 0.5 21 5 25 10 29 14.5 33.5 15.5 35Z'];
const cut = ` stroke="${BROWN}" stroke-width="10" paint-order="stroke"`;
export const back = (more = '') => sheet(`<rect width="${W}" height="${H}" rx="17" fill="${HORN}"/><rect x="11" y="11" width="228" height="328" rx="9" fill="${BROWN}"/>`
  + `<rect x="20" y="20" width="210" height="310" rx="5" fill="none" stroke="${HORN}" stroke-width="2.5" stroke-dasharray="9 7" stroke-linecap="round"/>`
  + `<g transform="translate(125 175)scale(.88)">${ends(path(BULL_HORN, HORN, cut)) + ends(path(RAM_HORN, HORN, cut) + line(RIDGES, BROWN, 2.8))
    + `<path d="${OVER[0]}" fill="none" stroke="${BROWN}" stroke-width="10"/>` + path(OVER[1], HORN)}</g>`, more);

// --- the peel ----------------------------------------------------------------------------
// Everything below is worked out as if the bottom edge were lifted: x runs along that edge, y towards
// it. A matrix turns the picture for the other three. `long` is how far it is to the opposite edge.
const EDGES = {
  b: { m: () => [1, 0, 0, 1, 0, 0], face: () => [1, 0, 0, 1, 0, 0], spot: (x, y) => [x, y], pull: (dx, dy) => -dy },
  t: { m: (w, h) => [-1, 0, 0, -1, w, h], face: (w, h) => [-1, 0, 0, -1, w, h], spot: (x, y) => [1 - x, 1 - y], pull: (dx, dy) => dy },
  r: { side: true, m: (w, h) => [0, -1, 1, 0, 0, h], face: (w, h) => [0, 1, -1, 0, h, 0], spot: (x, y) => [y, 1 - x], pull: (dx) => -dx },
  l: { side: true, m: (w) => [0, 1, -1, 0, w, 0], face: (w) => [0, -1, 1, 0, 0, w], spot: (x, y) => [1 - y, x], pull: (dx) => dx },
};
const SMALL = 64, OPENS = 0.62, BEND = 0.08, BOW = 0.16, MARGIN = 0.32;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (t) => { const c = clamp(t); return c * c * (3 - 2 * c); };
const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

/** What the hand of the house does, for anyone who only watches: a look at the short edge, then the long one, and there it holds its breath. */
function script(t) {
  if (t < 0.35) return { edge: 'b', p: 0.265 * smooth(t / 0.16) * (1 - smooth((t - 0.23) / 0.12)), at: 0.62 };
  const q = (t - 0.35) / 0.65, holds = smooth((q - 0.5) / 0.2);
  return { edge: 'r', p: 0.41 * smooth(q / 0.55) + holds * (0.012 * q + 0.005 * Math.sin(q * 58)), at: 0.42 };
}

let held = false; // the P key
if (globalThis.document) {
  const typing = (at) => at?.closest?.('input, textarea, select, [contenteditable]');
  addEventListener('keydown', (e) => { if (e.key?.toLowerCase() === 'p' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target)) held = true; });
  addEventListener('keyup', (e) => { if (e.key?.toLowerCase() === 'p') held = false; });
  addEventListener('blur', () => { held = false; });
}

const pictures = new Map();
/** A face as an image, for the canvas. `kind` is peel (no index), open or small. */
function picture(card, kind) {
  const key = `${card.rank}.${card.suit}.${kind}`;
  if (!pictures.has(key)) {
    const image = new Image(), size = ' width="750" height="1050"';
    image.src = `data:image/svg+xml,${encodeURIComponent(kind === 'small' ? smallFace(card, size) : face(card, kind === 'open', size))}`;
    pictures.set(key, image);
  }
  return pictures.get(key);
}
let strip; // scratch canvas: the flap before it is bowed

export class Card {
  /** card: { rank, suit } as in core/baccarat.js. canPeel(): may this user squeeze it right now? */
  constructor(card, { canPeel = () => false } = {}) {
    Object.assign(this, { card, canPeel, isOpen: false, shown: false, live: false, grab: null, keyed: false, frame: 0, last: 0 });
    this.name = `${NAMES[card.rank]} of ${SUITS[card.suit]}`;
    this.pose = { edge: 'b', p: 0, at: 0.5 };
    this.free = false; // true while the card finds its way back to the script
    const el = this.el = document.createElement('div');
    el.className = 'pc';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', 'Card face down');
    el.innerHTML = `<div class="pc-in"><i class="pc-shade"></i><div class="pc-back">${back()}</div><div class="pc-face">${face(card)}${smallFace(card)}</div><canvas hidden></canvas></div>`;
    [this.body] = el.children;
    [this.shade, this.back, this.face, this.canvas] = this.body.children;
    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.move(e));
    el.addEventListener('pointerup', (e) => this.up(e));
    for (const type of ['pointercancel', 'lostpointercapture']) el.addEventListener(type, (e) => { if (e.pointerId === this.grab?.id) this.letGo(); });
    el.addEventListener('contextmenu', (e) => { if (this.live) e.preventDefault(); });
  }

  // --- what the table calls
  turn(now = false) { this.isOpen = true; if (!this.shown) this.show(now, false); else if (now) this.settle(); }
  snap(now = false) { this.isOpen = true; if (!this.shown) this.show(now, true); else if (now) this.settle(); }

  squeeze(t) {
    if (this.shown) return;
    this.setLive(Boolean(this.canPeel()));
    const time = performance.now(), dt = Math.min(50, time - (this.last || time));
    this.last = time;
    if (still?.matches) { if (held && this.live) this.show(); return; }
    // Drawing a face takes a while, so both are made in the first moments, one a frame, while nothing moves yet.
    const missing = this.measure() && this.kinds().find((kind) => !this.flats[kind]);
    if (missing) this.flat(missing);
    if (this.grab?.edge) this.follow(this.grab, dt, 30);
    else if (held && this.live) { this.keyed = true; this.pose.p += dt / 1300; } else {
      if (this.keyed) { this.keyed = false; this.free = true; }
      this.follow(script(clamp(t)), dt, 90);
    }
    if ((this.grab?.edge || this.keyed) && this.pose.p > OPENS) return this.show();
    this.paint();
  }

  // --- the user's own hand
  setLive(on) {
    if (on === this.live) return;
    this.live = on;
    this.el.classList.toggle('live', on);
    if (!on) this.letGo();
  }
  down(e) {
    if (!this.live || this.grab || e.button) return;
    this.grab = { id: e.pointerId, x: e.offsetX, y: e.offsetY, since: e.timeStamp, edge: null, from: 0, p: 0, at: 0.5 };
    this.el.setPointerCapture(e.pointerId);
  }
  move(e) {
    const g = this.grab;
    if (g?.id !== e.pointerId) return;
    // offsetX and offsetY are measured on the card itself, so this also works when the table turns or scales it.
    const dx = e.offsetX - g.x, dy = e.offsetY - g.y, w = this.el.offsetWidth, h = this.el.offsetHeight;
    if (!g.edge) {
      if (Math.hypot(dx, dy) < 5) return;
      g.edge = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'r' : 'l') : dy < 0 ? 'b' : 't';
      g.from = g.edge === this.pose.edge ? this.pose.p : 0;
      g.moved = this.free = true;
    }
    const edge = EDGES[g.edge], x = clamp(e.offsetX / w), y = clamp(e.offsetY / h);
    g.p = g.from + edge.pull(dx, dy) / (edge.side ? w : h);
    g.at = { b: x, t: 1 - x, r: 1 - y, l: y }[g.edge];
    if (g.p <= 0) { Object.assign(g, { x: e.offsetX, y: e.offsetY, edge: null, p: 0 }); return; } // back flat: pick an edge again
    if (still?.matches) return;
    if (g.p > OPENS) this.free = false; // a quick flick: no catching up first
    if (this.free) return; // the next frames catch up
    this.follow(g, 0, 1);
    if (g.p > OPENS) this.show(); else this.paint();
  }
  up(e) {
    const g = this.grab;
    if (g?.id !== e.pointerId) return;
    this.letGo();
    if (still?.matches || (!g.moved && e.timeStamp - g.since < 600)) this.show();
  }
  letGo() { this.grab = null; this.free = true; }

  /** Moves the pose to where it should be: at once, or smoothly after a change of hands. */
  follow(want, dt, ease) {
    const pose = this.pose;
    if (!this.free) { Object.assign(pose, { edge: want.edge, p: want.p, at: want.at }); return; }
    if (pose.edge !== want.edge) {
      pose.p -= dt * (0.0015 + pose.p / ease);
      if (pose.p <= 0) Object.assign(pose, { edge: want.edge, p: 0, at: want.at });
      return;
    }
    const k = 1 - Math.exp(-dt / ease);
    pose.p += (want.p - pose.p) * k;
    pose.at += (want.at - pose.at) * k;
    if (Math.abs(want.p - pose.p) < 0.006) this.free = false;
  }

  // --- opening
  /** Shows the face to this user. `roll`: from where the peel is now, else a plain turn. */
  show(now = false, roll = true) {
    this.shown = true;
    this.setLive(false);
    this.el.setAttribute('aria-label', this.name);
    if (now || still?.matches || document.hidden) return this.settle();
    if (roll && this.measure() && this.texture(this.pose.edge, true)) {
      const from = { ...this.pose, p: Math.max(this.pose.p, 0.02) }, start = performance.now();
      const step = (time) => {
        const t = clamp((time - start) / 180), e = 1 - (1 - t) ** 2;
        if (t === 1) return this.settle();
        this.paint({ ...from, p: from.p + (1 - from.p) * e }, e);
        this.frame = requestAnimationFrame(step);
      };
      step(start);
      this.body.animate([{ scale: 1 }, { scale: 1.07, offset: 0.45 }, { scale: 1 }], { duration: 300, easing: 'ease-out' });
      return;
    }
    this.settle();
    const half = { easing: 'ease-out', offset: 0.5 };
    this.body.animate([{ transform: 'rotateY(0)', easing: 'ease-in' }, { transform: 'rotateY(90deg) scale(1.06)', offset: 0.5 }, { transform: 'rotateY(-90deg) scale(1.06)', ...half }, { transform: 'rotateY(0)' }], 250);
    this.back.animate([{ visibility: 'visible' }, { visibility: 'visible', offset: 0.5 }, { visibility: 'hidden', offset: 0.5 }, { visibility: 'hidden' }], 250);
    this.face.animate([{ visibility: 'hidden' }, { visibility: 'hidden', offset: 0.5 }, { visibility: 'visible', offset: 0.5 }, { visibility: 'visible' }], 250);
  }
  settle() {
    cancelAnimationFrame(this.frame);
    this.el.classList.add('up');
    for (const part of [this.shade, this.back]) part.removeAttribute('style');
    this.canvas.hidden = true;
    this.canvas.width = this.canvas.height = this.w = 0; // phones have little memory for canvases
    this.flats = this.textures = null;
  }

  // --- drawing
  /** Card size in real pixels. False while the card is not on the page. */
  measure() {
    const css = parseFloat(getComputedStyle(this.el).width) || 0;
    if (!css) return false;
    const seen = this.el.getBoundingClientRect(), grown = Math.sqrt((seen.width * seen.height) / (css * css * 1.4)) || 1;
    const scale = Math.min(4, devicePixelRatio * clamp(grown, 1, 2.5)), w = Math.round(css * scale);
    if (this.w && css === this.css && w < this.w * 1.15 && w > this.w * 0.7) return true;
    Object.assign(this, { css, w, h: Math.round(css * 1.4 * scale), flats: {}, textures: {}, painted: '' });
    this.m = Math.round(this.h * MARGIN);
    this.canvas.width = this.w + 2 * this.m;
    this.canvas.height = this.h + 2 * this.m;
    this.canvas.style.cssText = `left:${-100 * this.m / this.w}%;top:${-100 * this.m / this.h}%;width:${100 * this.canvas.width / this.w}%;height:${100 * this.canvas.height / this.h}%`;
    return true;
  }
  /** A face at the size of this card, drawn once. Null until the picture has loaded. */
  flat(kind) {
    if (this.flats[kind]) return this.flats[kind];
    const image = picture(this.card, kind);
    if (!image.complete || !image.naturalWidth) return null;
    return this.flats[kind] = this.turned(image, [1, 0, 0, 1, 0, 0], this.w, this.h);
  }
  turned(image, matrix, wide, high) {
    const c = document.createElement('canvas');
    Object.assign(c, { width: wide, height: high });
    const ctx = c.getContext('2d');
    ctx.setTransform(...matrix);
    ctx.drawImage(image, 0, 0, this.w, this.h);
    return c;
  }
  /** The kinds of face this card needs: for the peel, and to open with. */
  kinds() { return ['peel', this.css < SMALL ? 'small' : 'open']; }
  /** The face, laid out so that its row 0 is the edge that was lifted. */
  texture(name, open) {
    const kind = this.kinds()[open ? 1 : 0], flat = this.flat(kind), { w, h } = this, edge = EDGES[name];
    if (!flat || name === 'b') return flat;
    return this.textures[name + kind] ??= this.turned(flat, edge.face(w, h), ...(edge.side ? [h, w] : [w, h]));
  }

  /** Paints the card with one edge folded over. roll 0 to 1 is the way to open: the card slides back to its place while it rolls over. */
  paint({ edge: name, p, at } = this.pose, roll = 0) {
    if (!this.w) return;
    const { w, h, m, canvas, back: under, shade } = this, edge = EDGES[name], ctx = canvas.getContext('2d');
    const [wide, long] = edge.side ? [h, w] : [w, h], P = p * long, texture = p > 0.002 && this.texture(name, roll > 0), state = `${name}${p.toFixed(4)}${at.toFixed(3)}${roll}${Boolean(texture)}`;
    if (state === this.painted) return;
    this.painted = state;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.hidden = !texture;
    if (!texture) { under.removeAttribute('style'); shade.removeAttribute('style'); return; }

    // The card runs flat, goes round a bend of radius r, and comes back over itself. Seen from above,
    // the first quarter of the bend is hidden, the second shows the face squeezed together.
    const most = (edge.side ? 0.6 : 1) * BEND * h, r = Math.min(most, 0.44 * P) * (1 - roll ** 3), flat = P + r - Math.PI * r, tall = flat + r, slide = roll * long;
    const cast = Math.round(0.13 * h * smooth(p / 0.12)) + 2, over = Math.ceil(wide * 0.03);
    strip ??= document.createElement('canvas');
    if (strip.width < wide + 2 * over || strip.height < cast + long + 4) { strip.width = Math.max(strip.width, wide + 2 * over); strip.height = Math.max(strip.height, Math.ceil(cast + long + 4)); }
    const s = strip.getContext('2d'), up = 0.022 * w * (r / most); // nearer to the eye, so a little wider
    s.setTransform(1, 0, 0, 1, 0, 0);
    s.globalCompositeOperation = 'source-over';
    s.clearRect(0, 0, strip.width, strip.height);
    if (flat > 0) s.drawImage(texture, 0, 0, wide, flat, over - up / 2, cast, wide + up, flat);
    for (let i = 0, n = 12; i < n && r > 0.5; i++) {
      const a = (i / n) * Math.PI / 2, b = ((i + 1) / n) * Math.PI / 2, y = r * Math.sin(a), e = up * (1 + Math.cos(a)) / 2;
      s.drawImage(texture, 0, flat + r * a, wide, r * (b - a), over - e / 2, cast + flat + y, wide + e, r * Math.sin(b) - y + 0.7);
    }
    // Light from above: dark where the paper turns away, a soft gloss on top of the bend.
    const end = cast + tall, light = s.createLinearGradient(0, end, 0, cast), depth = (d) => clamp((d * r) / tall);
    light.addColorStop(0, '#4a2c1499');
    light.addColorStop(depth(0.1), '#5a381c66');
    light.addColorStop(depth(0.35), '#6b452422');
    light.addColorStop(depth(0.6), '#fff0');
    light.addColorStop(depth(0.95), '#ffffff78');
    light.addColorStop(depth(1.5), '#fff0');
    light.addColorStop(1, `rgba(90,56,28,${0.1 * (1 - roll)})`);
    s.globalCompositeOperation = 'source-atop';
    s.fillStyle = light;
    s.fillRect(0, cast, strip.width, tall + 1);
    // Its shadow on the back of the card.
    const dark = s.createLinearGradient(0, cast + 0.05 * h, 0, 0), k = (1 - roll) * smooth(p / 0.1) * smooth((0.56 - p) / 0.1); // none past the middle: no back left to fall on
    dark.addColorStop(0, `rgba(10,5,2,${0.62 * k})`);
    dark.addColorStop(0.3, `rgba(10,5,2,${0.42 * k})`);
    dark.addColorStop(0.65, `rgba(10,5,2,${0.13 * k})`);
    dark.addColorStop(1, 'rgba(10,5,2,0)');
    s.globalCompositeOperation = 'destination-over';
    s.fillStyle = dark;
    s.fillRect(over, 0, wide, cast + Math.min(tall, 0.05 * h));

    // Paper lifts most where the finger is, so every column is folded at its own depth.
    const [a, b, c, d, e, f] = edge.m(w, h), bow = BOW * (1 - roll), lift = (x) => P * (1 - bow * (x - at) ** 2), hidden = tall - P;
    ctx.setTransform(a, b, c, d, e + m, f + m);
    const thin = Math.max(2, Math.round(w / 110));
    for (let x = -over; x < wide + over; x += thin) {
      const own = lift((x + thin / 2) / wide), size = (own + hidden) / tall, top = long - 2 * own - hidden + slide;
      ctx.drawImage(strip, x + over, 0, thin, cast + tall + 1, x, top - cast * size, thin, (cast + tall + 1) * size);
    }

    // What is left of the back, cut along the same bow, and the shadow of the card on the felt.
    const points = [edge.spot(0, 0), edge.spot(1, 0)];
    for (let i = 12; i >= 0; i--) points.push(edge.spot(i / 12, 1 - (lift(i / 12) + r * 0.4) / long));
    under.style.clipPath = `polygon(${points.map(([x, y]) => `${(x * 100).toFixed(2)}% ${(y * 100).toFixed(2)}%`).join(',')})`;
    const [ox, oy] = edge.spot(0, 0), [ex, ey] = edge.spot(0, roll);
    under.style.translate = `${(ex - ox) * 100}% ${(ey - oy) * 100}%`;
    const far = `${Math.min(roll, 1 - (2 * Math.min(lift(0), lift(1)) + hidden - slide) / long) * 100}%`, near = `${(p - roll) * 100}%`;
    shade.style.inset = { b: `${far} 0 ${near}`, t: `${near} 0 ${far}`, r: `0 ${near} 0 ${far}`, l: `0 ${far} 0 ${near}` }[name];
  }
}
