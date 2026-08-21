// ---------- Skeletal (line-angle) structure rendering via OpenChemLib ----------
// Renders monochrome-black skeletal formulas as vector SVG so they stay crisp
// at any display size and when rasterized for download/copy.

import { Molecule } from 'openchemlib';

export function renderSkeletalSVG(smiles, width = 900, height = 620) {
  const mol = Molecule.fromSmiles(smiles);
  mol.ensureHelperArrays(Molecule.cHelperNeighbours);
  mol.inventCoordinates();

  const svg = mol.toSVG(width, height, 'skeletal', {
    autoCrop: true,
    autoCropMargin: 24,
    noImplicitAtomLabelColors: true,
    noStereoProblem: true,
    suppressChiralText: true,
    suppressCIPParity: true,
    suppressESR: true,
    noColorOnESRAndCIP: true,
    strokeWidth: '1.3',
    factorTextSize: 1.25,
  });
  return tightenChargeLabels(svg);
}

// OCL places charge (+/-) superscripts quite far from their parent atom
// label at this scale, so they read as stray marks floating in empty space.
// Pull each charge glyph most of the way back toward the atom label it
// belongs to, keeping OCL's chosen direction (it already avoids bond lines).
function tightenChargeLabels(svg) {
  const textRe = /<text x="([-\d.]+)" y="([-\d.]+)"([^>]*?)font-size="([\d.]+)"([^>]*)>([^<]*)<\/text>/g;
  const texts = [];
  let m;
  while ((m = textRe.exec(svg))) {
    texts.push({
      full: m[0],
      rawX: m[1],
      rawY: m[2],
      x: parseFloat(m[1]),
      y: parseFloat(m[2]),
      fontSize: parseFloat(m[4]),
      content: m[6],
      index: m.index,
    });
  }
  if (texts.length === 0) return svg;

  // Atom center circles (invisible hit-targets OCL emits per atom) give the
  // true per-atom position, which disambiguates charge ownership in cases
  // where two labelled atoms sit near each other (e.g. sulfate's two O-).
  const circleRe = /<circle id="[^"]*:Atom:\d+" class="event" cx="([-\d.]+)" cy="([-\d.]+)"/g;
  const atomCenters = [];
  while ((m = circleRe.exec(svg))) {
    atomCenters.push({ x: parseFloat(m[1]), y: parseFloat(m[2]) });
  }

  const maxFont = Math.max(...texts.map((t) => t.fontSize));
  const atomLabels = texts.filter((t) => t.fontSize === maxFont);
  const charges = texts.filter((t) => t.fontSize < maxFont && /^\d*[+-]$/.test(t.content.trim()));
  if (charges.length === 0 || atomLabels.length === 0) return svg;

  const nearestOf = (list, x, y) => {
    let best = null;
    let bestDist = Infinity;
    list.forEach((item) => {
      const d = Math.hypot(item.x - x, item.y - y);
      if (d < bestDist) { bestDist = d; best = item; }
    });
    return best;
  };

  let result = svg;
  charges
    .slice()
    .sort((a, b) => b.index - a.index)
    .forEach((chg) => {
      // Find which real atom (by true center, not text-anchor position) this
      // charge belongs to — disambiguates cases like sulfate's two O- where
      // a neighbouring atom's label can otherwise look "nearer" to the text.
      const ownerAtom = atomCenters.length ? nearestOf(atomCenters, chg.x, chg.y) : null;
      if (!ownerAtom) return;

      // Shrink the distance from the atom's true center to the charge glyph,
      // keeping OCL's chosen direction (it already steers clear of bond
      // lines) but pulling it in from "floating in empty space" to "reads as
      // attached to this atom".
      const shrink = 0.85;
      const newX = (ownerAtom.x + (chg.x - ownerAtom.x) * shrink).toFixed(2);
      const newY = (ownerAtom.y + (chg.y - ownerAtom.y) * shrink).toFixed(2);
      const newTag = chg.full
        .replace(`x="${chg.rawX}"`, `x="${newX}"`)
        .replace(`y="${chg.rawY}"`, `y="${newY}"`);
      result = result.slice(0, chg.index) + newTag + result.slice(chg.index + chg.full.length);
    });
  return result;
}
