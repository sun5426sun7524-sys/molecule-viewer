// ---------- Lewis (dot) structure generation via OpenChemLib ----------
// Parses a SMILES string into an explicit-hydrogen molecule, computes
// formal lone-pair counts per atom, and renders a custom SVG diagram
// with bond lines plus lone-pair dots placed in open angular slots.

import { Molecule } from 'openchemlib';

const VALENCE_ELECTRONS = {
  1: 1, 5: 3, 6: 4, 7: 5, 8: 6, 9: 7, // H, B, C, N, O, F
  14: 4, 15: 5, 16: 6, 17: 7, // Si, P, S, Cl
  35: 7, 53: 7, // Br, I
};

export function buildLewisModel(smiles) {
  const mol = Molecule.fromSmiles(smiles);
  mol.ensureHelperArrays(Molecule.cHelperNeighbours);
  // Lay out the heavy-atom skeleton first, then expand hydrogens into it —
  // calling addImplicitHydrogens() before inventCoordinates() causes OCL to
  // collapse the newly-added explicit H atoms back to implicit ones.
  mol.inventCoordinates();
  mol.addImplicitHydrogens();
  mol.ensureHelperArrays(Molecule.cHelperNeighbours);

  const atomCount = mol.getAllAtoms();
  if (atomCount > 60) throw new Error('TOO_LARGE');

  const atoms = [];
  for (let i = 0; i < atomCount; i++) {
    const atomicNo = mol.getAtomicNo(i);
    const charge = mol.getAtomCharge(i);
    const occupied = mol.getOccupiedValence(i);
    const ve = VALENCE_ELECTRONS[atomicNo];
    let lonePairs = 0;
    if (ve !== undefined) {
      const remaining = ve - charge - occupied;
      lonePairs = remaining > 0 ? Math.floor(remaining / 2) : 0;
    }
    atoms.push({
      symbol: mol.getAtomLabel(i),
      x: mol.getAtomX(i),
      y: mol.getAtomY(i),
      charge,
      lonePairs,
    });
  }

  const bondCount = mol.getAllBonds();
  const bonds = [];
  for (let i = 0; i < bondCount; i++) {
    bonds.push({
      a1: mol.getBondAtom(0, i),
      a2: mol.getBondAtom(1, i),
      order: mol.getBondOrder(i),
    });
  }

  fixOverlappingAtoms(atoms, bonds);
  // A connected graph with more edges than (vertices - 1) contains a cycle.
  // The grid layout below is a tree-shaped BFS walk, so forcing a ring
  // through it just tangles the drawing — leave ring-containing molecules
  // on OCL's natural layout instead of a broken right-angle attempt.
  if (bonds.length <= atoms.length - 1) {
    applyOrthogonalLayout(atoms, bonds);
  }

  return { atoms, bonds };
}

// Redraw the molecule the way a chemistry-class structural/Lewis diagram is
// hand-drawn, instead of OCL's natural (uniform ~120°) 2D depiction:
//  - a 4-substituent (sp3-style) atom gets a 90° cardinal cross — e.g.
//    ethanol's carbons, H's straight up/down, chain continuing left/right.
//  - a 3-substituent (sp2-style) atom, e.g. a carbonyl carbon, gets a true
//    120° trigonal "Y" instead of being squeezed onto the 90° grid.
//  - a lone remaining substituent (usually a terminal H) continues the
//    incoming bond straight through rather than turning — H-C-C-O-H stays
//    one straight line.
const BOND_LEN = 1.5;
const CARDINALS_DEG = [0, 90, 180, 270];

function applyOrthogonalLayout(atoms, bonds) {
  const n = atoms.length;
  if (n === 0) return;
  const adj = Array.from({ length: n }, () => []);
  bonds.forEach((b) => {
    adj[b.a1].push(b.a2);
    adj[b.a2].push(b.a1);
  });

  // Start from the leftmost heavy (non-H) atom so chains read left-to-right,
  // matching how these diagrams are conventionally drawn.
  const heavyIdx = atoms.map((_, i) => i).filter((i) => atoms[i].symbol !== 'H');
  const pool = heavyIdx.length ? heavyIdx : atoms.map((_, i) => i);
  const root = pool.reduce((best, i) => (atoms[i].x < atoms[best].x ? i : best), pool[0]);

  const origX = atoms.map((a) => a.x);
  const origY = atoms.map((a) => a.y);
  const pos = new Array(n);
  const usedAngles = Array.from({ length: n }, () => []); // degrees occupied at this atom, in its own frame
  const placed = [];
  const visited = new Array(n).fill(false);

  const norm = (d) => ((d % 360) + 360) % 360;
  const angDiff = (a, b) => {
    const d = Math.abs(norm(a) - norm(b)) % 360;
    return d > 180 ? 360 - d : d;
  };
  const isTaken = (u, deg) => usedAngles[u].some((a) => angDiff(a, deg) < 1);
  const cellFree = (x, y) => !placed.some((p) => Math.hypot(p.x - x, p.y - y) < BOND_LEN * 0.6);

  const bondOrder = (a, b) => {
    const bd = bonds.find((x) => (x.a1 === a && x.a2 === b) || (x.a2 === a && x.a1 === b));
    return bd ? bd.order : 1;
  };
  // A trigonal atom with a double bond (a carbonyl carbon, say) reads far
  // more like the textbook drawing when that double bond points straight
  // up. That only works if the bond bringing this atom's *parent* connects
  // at exactly the right angle — see the two carbonylTarget checks below.
  const isCarbonylLike = atoms.map(
    (_, i) => adj[i].length === 3 && adj[i].some((j) => bondOrder(i, j) === 2),
  );

  const place = (idx, x, y) => {
    pos[idx] = { x, y };
    visited[idx] = true;
    placed.push({ x, y });
  };
  place(root, 0, 0);

  const queue = [root];
  while (queue.length) {
    const u = queue.shift();
    const totalDegree = adj[u].length;
    const neighbors = adj[u]
      .filter((v) => !visited[v])
      // Place the double-bonded neighbour first when u itself is trigonal,
      // so it's first in line to claim the "straight up" (90°) slot below.
      .sort((a, b) => {
        const dbA = bondOrder(u, a) === 2 ? 0 : 1;
        const dbB = bondOrder(u, b) === 2 ? 0 : 1;
        if (dbA !== dbB) return dbA - dbB;
        return (atoms[a].symbol === 'H' ? 1 : 0) - (atoms[b].symbol === 'H' ? 1 : 0);
      });

    neighbors.forEach((v) => {
      if (visited[v]) return;
      const stillUnvisited = neighbors.filter((x) => !visited[x]);
      const origAngle = (Math.atan2(origY[v] - origY[u], origX[v] - origX[u]) * 180) / Math.PI;

      // An ordered list of candidate angles to try — most-preferred first —
      // so that if the top choice happens to collide with an atom placed
      // elsewhere in the molecule (e.g. straight "up" from a trigonal
      // carbon's substituent running into that carbon's own carbonyl O),
      // we pick a different direction instead of just pushing the same
      // direction further and further out.
      let candidates;
      if (isCarbonylLike[v]) {
        // v will need its own 90° ("straight up") slot free for its C=O.
        // That only happens if *this* bond (from u into v) lands v's
        // parent-facing angle at 30° or 150° — the two angles whose 120°
        // family is exactly {90, 210, 330}. Pick whichever is closer to
        // the original layout's direction.
        candidates = [30, 150].sort((a, b) => angDiff(origAngle, a) - angDiff(origAngle, b));
      } else if (totalDegree === 3) {
        if (usedAngles[u].length === 0) {
          // First substituent at a 3-way atom with no fixed parent yet
          // (u is the root): if it's the double bond, aim it straight up.
          candidates = [bondOrder(u, v) === 2 ? 90 : origAngle];
        } else {
          const ref = usedAngles[u][0];
          const optA = norm(ref + 120);
          const optB = norm(ref - 120);
          if (bondOrder(u, v) === 2 && !isTaken(u, 90) && (angDiff(optA, 90) < 1 || angDiff(optB, 90) < 1)) {
            candidates = [angDiff(optA, 90) < 1 ? optA : optB];
          } else {
            candidates = [isTaken(u, optA) ? optB : optA];
          }
        }
      } else if (stillUnvisited.length === 1 && usedAngles[u].length === 1) {
        const parentAngle = usedAngles[u][0];
        if (CARDINALS_DEG.some((c) => angDiff(parentAngle, c) < 1)) {
          // Arrived on a 90° cardinal bond (a normal sp3 chain) — continue
          // straight through, e.g. an alcohol's -O-H extending the H-C-C-O-H
          // line rather than turning.
          candidates = [norm(parentAngle + 180)];
        } else {
          // Arrived on a 120° bond off a trigonal atom (e.g. the -O-H of a
          // carboxylic acid, hanging off a carbonyl carbon). Continuing
          // straight would draw one long diagonal line; bending by another
          // 120° instead keeps the same zigzag the trigonal atom started,
          // landing this bond parallel to one of the trigonal atom's other
          // bonds — the conventional look for e.g. -C(=O)-O-H.
          const optA = norm(parentAngle + 120);
          const optB = norm(parentAngle - 120);
          candidates = [optA, optB].sort((a, b) => angDiff(origAngle, a) - angDiff(origAngle, b));
        }
      } else {
        const free = CARDINALS_DEG.filter((c) => !isTaken(u, c));
        candidates = (free.length ? free : CARDINALS_DEG)
          .slice()
          .sort((a, b) => angDiff(origAngle, a) - angDiff(origAngle, b));
      }

      let angle = candidates[0];
      let x;
      let y;
      let found = false;
      for (const cand of candidates) {
        const rad = (cand * Math.PI) / 180;
        const cx = pos[u].x + Math.cos(rad) * BOND_LEN;
        const cy = pos[u].y + Math.sin(rad) * BOND_LEN;
        if (cellFree(cx, cy)) { angle = cand; x = cx; y = cy; found = true; break; }
      }
      if (!found) {
        // Every candidate direction collides at the standard bond length —
        // typically two sibling branches (e.g. isopropanol's two methyls,
        // each perpendicular off the central carbon) whose own substituents
        // land on the exact same spot. Nudge the angle in small steps first
        // rather than stretching the bond length, since one bond twice as
        // long as its neighbours reads as a mistake; only stretch the
        // length as a last resort if no nearby angle clears it either.
        for (let step = 1; step <= 6 && !found; step++) {
          for (const sign of [1, -1]) {
            const testAngle = norm(angle + sign * step * 10);
            const rad = (testAngle * Math.PI) / 180;
            const cx = pos[u].x + Math.cos(rad) * BOND_LEN;
            const cy = pos[u].y + Math.sin(rad) * BOND_LEN;
            if (cellFree(cx, cy)) { angle = testAngle; x = cx; y = cy; found = true; break; }
          }
        }
      }
      if (!found) {
        const rad = (angle * Math.PI) / 180;
        let radius = BOND_LEN;
        x = pos[u].x + Math.cos(rad) * radius;
        y = pos[u].y + Math.sin(rad) * radius;
        while (!cellFree(x, y) && radius < BOND_LEN * 3) {
          radius += BOND_LEN * 0.5;
          x = pos[u].x + Math.cos(rad) * radius;
          y = pos[u].y + Math.sin(rad) * radius;
        }
      }

      usedAngles[u].push(angle);
      usedAngles[v].push(norm(angle + 180));
      place(v, x, y);
      queue.push(v);
    });
  }

  atoms.forEach((a, i) => {
    const p = pos[i] || { x: 0, y: 0 };
    a.x = p.x;
    a.y = p.y;
  });
}

// When the heavy-atom skeleton is a single atom (water, ammonia, methane,
// HCl, ...), OCL's addImplicitHydrogens() places every hydrogen at the exact
// same coordinates as their parent atom instead of spreading them out. Spread
// any such coincident neighbours evenly around their shared centre so bonds
// and lone-pair slots don't overlap.
function fixOverlappingAtoms(atoms, bonds) {
  const EPS = 0.02;
  const neighborsOf = (idx) =>
    bonds
      .filter((b) => b.a1 === idx || b.a2 === idx)
      .map((b) => (b.a1 === idx ? b.a2 : b.a1));

  atoms.forEach((center, ci) => {
    const coincident = [];
    const usedAngles = [];
    neighborsOf(ci).forEach((ni) => {
      const dx = atoms[ni].x - center.x;
      const dy = atoms[ni].y - center.y;
      if (Math.hypot(dx, dy) < EPS) coincident.push(ni);
      else usedAngles.push(Math.atan2(dy, dx));
    });
    if (coincident.length === 0) return;

    let startAngle = -Math.PI / 2;
    if (usedAngles.length) {
      const avgX = usedAngles.reduce((s, a) => s + Math.cos(a), 0);
      const avgY = usedAngles.reduce((s, a) => s + Math.sin(a), 0);
      startAngle = Math.atan2(avgY, avgX) + Math.PI;
    }
    const n = coincident.length;
    const step = n === 2 ? (104.5 * Math.PI) / 180 : (2 * Math.PI) / n;
    const radius = 0.9;
    coincident.forEach((ni, k) => {
      const angle = n === 2
        ? startAngle + step * (k - 0.5)
        : startAngle + step * k;
      atoms[ni].x = center.x + radius * Math.cos(angle);
      atoms[ni].y = center.y + radius * Math.sin(angle);
    });
  });
}

function chargeLabel(charge) {
  if (!charge) return '';
  const sup = { 1: '+', 2: '2+', 3: '3+', '-1': '-', '-2': '2-', '-3': '3-' };
  return sup[charge] || (charge > 0 ? '+' : '-');
}

// Two visual presets, switchable per card at render time:
//  - default: current proportions (large-ish letters, short thin bonds)
//  - bold: matches the skeletal-formula card's bigger/bolder look
const STYLE_PRESETS = {
  default: {
    scaleCap: 46, labelR: 18, fontSize: 26, chargeFontSize: 15,
    strokeWidth: 1.4, doubleOffset: [-4, 4], tripleOffset: [-7, 0, 7],
    dotGap: 4.5, dotRadius: 2.2,
  },
  bold: {
    scaleCap: 74, labelR: 30, fontSize: 48, chargeFontSize: 26,
    strokeWidth: 4.5, doubleOffset: [-7, 7], tripleOffset: [-11.5, 0, 11.5],
    dotGap: 7.5, dotRadius: 3.8,
  },
};

// options.showLonePairs=false renders a plain structural formula (every
// atom and bond drawn out, charges included) without lone-pair dots — the
// "구조식" a chemistry class expects, as opposed to the full "전자식"/Lewis
// dot structure. options.style picks a STYLE_PRESETS key.
export function renderLewisSVG(model, width = 460, height = 380, options = {}) {
  const { showLonePairs = true, style = 'default' } = options;
  const preset = STYLE_PRESETS[style] || STYLE_PRESETS.default;
  const { atoms, bonds } = model;
  if (atoms.length === 0) return '';

  const pad = 40;
  const xs = atoms.map((a) => a.x);
  const ys = atoms.map((a) => a.y);
  const spanX = Math.max(Math.max(...xs) - Math.min(...xs), 0.01);
  const spanY = Math.max(Math.max(...ys) - Math.min(...ys), 0.01);
  // Ring-containing molecules keep OCL's natural layout (see buildLewisModel)
  // instead of our uniform BOND_LEN grid, and OCL deliberately draws C-H
  // bonds *shorter* than C-C ones (as little as a third the length) — fine
  // for its own small, uncircled labels, but our much bigger label text
  // would then overlap the moment that short bond gets shortened further by
  // LABEL_R on each end. Calibrate the scale off this molecule's actual
  // *typical* bond length instead of assuming every bond is BOND_LEN, so a
  // ring's shortest bonds still end up long enough on screen.
  const bondLens = bonds
    .map((b) => Math.hypot(atoms[b.a1].x - atoms[b.a2].x, atoms[b.a1].y - atoms[b.a2].y))
    .filter((l) => l > 0.01)
    .sort((a, b) => a - b);
  // The 25th percentile (rather than the median) so a minority of
  // even-shorter bonds — e.g. a handful of ring C-H's drawn shorter still
  // than the rest — don't end up under-scaled and overlapping regardless.
  const refBondLen = bondLens.length
    ? bondLens[Math.floor(bondLens.length * 0.25)]
    : BOND_LEN;
  const scale = (preset.scaleCap * BOND_LEN) / refBondLen;
  const contentW = spanX * scale;
  const contentH = spanY * scale;
  const svgWidth = Math.max(width, contentW + pad * 2);
  const svgHeight = Math.max(height, contentH + pad * 2);
  const offX = (svgWidth - contentW) / 2 - Math.min(...xs) * scale;
  const offY = (svgHeight - contentH) / 2 - Math.min(...ys) * scale;

  const px = (x) => offX + x * scale;
  // molecule y grows upward; SVG y grows downward
  const py = (y) => svgHeight - (offY + y * scale);

  const pts = atoms.map((a) => ({ x: px(a.x), y: py(a.y) }));
  const LABEL_R = preset.labelR;

  let svg = `<svg viewBox="0 0 ${svgWidth} ${svgHeight}" xmlns="http://www.w3.org/2000/svg" font-family="Arial, 'Helvetica Neue', sans-serif">`;

  // bonds
  bonds.forEach((b) => {
    const p1 = pts[b.a1];
    const p2 = pts[b.a2];
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    // shorten line ends so they stop at the atom label circle
    const sx1 = p1.x + ux * LABEL_R;
    const sy1 = p1.y + uy * LABEL_R;
    const sx2 = p2.x - ux * LABEL_R;
    const sy2 = p2.y - uy * LABEL_R;
    const nx = -uy;
    const ny = ux;
    const order = Math.max(1, Math.min(3, b.order || 1));
    const offsets = order === 1 ? [0] : order === 2 ? preset.doubleOffset : preset.tripleOffset;
    offsets.forEach((o) => {
      svg += `<line x1="${sx1 + nx * o}" y1="${sy1 + ny * o}" x2="${sx2 + nx * o}" y2="${sy2 + ny * o}" stroke="var(--text)" stroke-width="${preset.strokeWidth}" stroke-linecap="round"/>`;
    });
  });

  // atom labels + lone pair dots
  const CARDINALS = [0, 90, 180, 270];
  atoms.forEach((a, i) => {
    const p = pts[i];
    const neighborAngles = [];
    bonds.forEach((b) => {
      if (b.a1 === i) neighborAngles.push(angleDeg(pts[b.a2].x - p.x, pts[b.a2].y - p.y));
      if (b.a2 === i) neighborAngles.push(angleDeg(pts[b.a1].x - p.x, pts[b.a1].y - p.y));
    });

    // No backdrop shape behind the letter — bonds already stop short at
    // LABEL_R, so the label just floats on its own. A filled circle here
    // would show up as an opaque disc when the exported PNG (transparent
    // background) is pasted onto anything but a white slide.
    svg += `<text x="${p.x}" y="${p.y}" fill="var(--text)" font-size="${preset.fontSize}" text-anchor="middle" dominant-baseline="central">${a.symbol}</text>`;

    // On the orthogonal grid layout every bond lands exactly on a cardinal
    // direction, so lone pairs can simply take whichever cardinal slots are
    // free — the usual "spread evenly around the atom" look. Ring-containing
    // molecules skip the grid layout (see buildLewisModel) and keep OCL's
    // natural, non-cardinal bond angles, so fall back to the old "widest
    // gap" search there instead.
    const isOrthogonal = neighborAngles.every((n) => CARDINALS.some((c) => angularDist(c, n) < 5));
    let usedSlots = [];
    if (showLonePairs && a.lonePairs > 0) {
      if (isOrthogonal) {
        const isNear = (c) => neighborAngles.some((n) => angularDist(c, n) < 20);
        const freeCardinals = CARDINALS.filter((c) => !isNear(c));
        usedSlots = freeCardinals.slice(0, a.lonePairs);
        if (usedSlots.length < a.lonePairs) {
          const remaining = a.lonePairs - usedSlots.length;
          const extra = pickSlots([45, 135, 225, 315], [...neighborAngles, ...usedSlots], remaining);
          usedSlots = usedSlots.concat(extra);
        }
      } else {
        usedSlots = pickSlots([0, 180, 90, 270, 45, 135, 225, 315], neighborAngles, a.lonePairs);
      }
    }

    if (a.charge) {
      // Draw the charge as a small superscript just outside the label
      // circle. Default to the conventional upper-right corner and only
      // move away from it when something actually sits close by — always
      // picking whichever corner is "most open" (the old behaviour) made
      // the charge land in a different corner per atom, which reads as
      // random rather than as a consistent notation.
      const chargeSlot = pickChargeSlot([...neighborAngles, ...usedSlots]);
      const rad = (chargeSlot * Math.PI) / 180;
      const cx = p.x + Math.cos(rad) * (LABEL_R + 4);
      const cy = p.y + Math.sin(rad) * (LABEL_R + 4);
      svg += `<text x="${cx}" y="${cy}" fill="var(--text)" font-size="${preset.chargeFontSize}" text-anchor="middle" dominant-baseline="central">${chargeLabel(a.charge)}</text>`;
    }

    if (showLonePairs && a.lonePairs > 0) {
      const dotR = LABEL_R + 6;
      const gap = preset.dotGap;
      usedSlots.forEach((deg) => {
        const rad = (deg * Math.PI) / 180;
        const rx = Math.cos(rad);
        const ry = Math.sin(rad);
        const tx = -ry;
        const ty = rx;
        const cx = p.x + rx * dotR;
        const cy = p.y + ry * dotR;
        svg += `<circle cx="${cx + tx * gap}" cy="${cy + ty * gap}" r="${preset.dotRadius}" fill="var(--text)"/>`;
        svg += `<circle cx="${cx - tx * gap}" cy="${cy - ty * gap}" r="${preset.dotRadius}" fill="var(--text)"/>`;
      });
    }
  });

  svg += '</svg>';
  return svg;
}

function angleDeg(dx, dy) {
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  return deg;
}

function angularDist(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

// Prefer the conventional upper-right corner for a charge superscript;
// step around to the next corner only if something occupies that direction.
function pickChargeSlot(occupied) {
  const preferred = [-45, 45, -135, 135];
  const minClearance = 35;
  for (const deg of preferred) {
    const clearance = occupied.length ? Math.min(...occupied.map((o) => angularDist(deg, o))) : 180;
    if (clearance >= minClearance) return deg;
  }
  return pickSlots(preferred, occupied, 1)[0];
}

// Choose `count` slot angles that stay as far as possible from occupied
// bond directions (and from each other), so lone-pair dots don't overlap bonds.
function pickSlots(candidates, occupied, count) {
  const chosen = [];
  const taken = [...occupied];
  for (let n = 0; n < count; n++) {
    let best = null;
    let bestScore = -1;
    candidates.forEach((deg) => {
      if (chosen.includes(deg)) return;
      const score = taken.length ? Math.min(...taken.map((t) => angularDist(deg, t))) : 180;
      if (score > bestScore) {
        bestScore = score;
        best = deg;
      }
    });
    if (best === null) best = candidates[n % candidates.length];
    chosen.push(best);
    taken.push(best);
  }
  return chosen;
}
