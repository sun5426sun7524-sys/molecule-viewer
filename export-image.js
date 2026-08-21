// ---------- Export an inline <svg> as a high-resolution PNG ----------
// Used to let users download or clipboard-copy the skeletal/Lewis diagrams
// for use in class slides. Rasterizes at a high pixel multiplier with a
// transparent background, so the image drops cleanly onto a slide instead
// of carrying a white box around it.

const EXPORT_SCALE = 4;
const MIN_EXPORT_PX = 1400;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image load failed'));
    img.src = url;
  });
}

function svgPixelSize(svgEl) {
  const parse = (attr) => {
    const raw = svgEl.getAttribute(attr);
    if (!raw) return null;
    const n = parseFloat(raw);
    return Number.isFinite(n) ? n : null;
  };
  const w = parse('width');
  const h = parse('height');
  if (w && h) return { width: w, height: h };

  const vb = svgEl.getAttribute('viewBox');
  if (vb) {
    const parts = vb.trim().split(/\s+/).map(Number);
    if (parts.length === 4) return { width: parts[2], height: parts[3] };
  }
  return { width: 400, height: 300 };
}

// The SVG is rasterized via a Blob URL loaded into a detached <img>, which
// renders in an isolated document with no access to this page's stylesheet
// — `fill="var(--text)"` etc. would silently fail to resolve there. Bake in
// the current theme's actual colors before serializing so the export always
// matches what's on screen.
function resolveThemeColors(svgString) {
  const style = getComputedStyle(document.documentElement);
  const text = style.getPropertyValue('--text').trim() || '#000000';
  const panel = style.getPropertyValue('--panel').trim() || '#ffffff';
  return svgString.replace(/var\(--text\)/g, text).replace(/var\(--panel\)/g, panel);
}

async function svgToPngBlob(svgEl) {
  const { width, height } = svgPixelSize(svgEl);
  const scale = Math.max(EXPORT_SCALE, MIN_EXPORT_PX / Math.max(width, height));

  const svgString = resolveThemeColors(new XMLSerializer().serializeToString(svgEl));
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    // No background fill — the canvas starts fully transparent, so the
    // exported PNG carries an alpha channel instead of a white box.
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function downloadSvgAsPng(svgEl, filename) {
  const blob = await svgToPngBlob(svgEl);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function copySvgAsPng(svgEl) {
  const blob = await svgToPngBlob(svgEl);
  if (!navigator.clipboard || !window.ClipboardItem) {
    throw new Error('CLIPBOARD_UNSUPPORTED');
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}
