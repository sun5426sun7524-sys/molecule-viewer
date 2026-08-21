import { buildLewisModel, renderLewisSVG } from './lewis.js';
import { renderSkeletalSVG } from './skeletal.js';
import { downloadSvgAsPng, copySvgAsPng } from './export-image.js';

// ---------- PubChem lookup ----------

const PUG = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';

// PubChem's name→CID resolution appears to get individually throttled for
// whichever exact query strings get hit the most (this app's own six example
// chips included, after enough repeat testing) even while everything else
// on the API responds fine. Their CIDs are public and effectively permanent,
// so route our own example compounds straight to the CID-based property
// lookup and skip the flaky name lookup for them entirely.
const KNOWN_CIDS = {
  water: 962,
  ethanol: 702,
  'acetic acid': 176,
  glucose: 5793,
  caffeine: 2519,
  'propan-2-ol': 3776,
};

// PubChem doesn't index Korean compound names, so a Korean query would just
// 404. This maps common general-chemistry Korean names to the English name
// PubChem does recognize; the resolved English name then flows through the
// normal cache/KNOWN_CIDS/PubChem lookup untouched. Deliberately scoped to
// what a 일반화학 course actually covers, not an exhaustive dictionary.
const KOREAN_NAMES = {
  // simple / inorganic
  '물': 'water', '산소': 'oxygen', '질소': 'nitrogen', '수소': 'hydrogen',
  '이산화탄소': 'carbon dioxide', '일산화탄소': 'carbon monoxide',
  '암모니아': 'ammonia', '오존': 'ozone',
  '이산화황': 'sulfur dioxide', '삼산화황': 'sulfur trioxide',
  '이산화질소': 'nitrogen dioxide', '일산화질소': 'nitric oxide',
  '과산화수소': 'hydrogen peroxide',
  '헬륨': 'helium', '네온': 'neon', '아르곤': 'argon',
  '염소': 'chlorine', '플루오린': 'fluorine', '불소': 'fluorine',
  '브로민': 'bromine', '브롬': 'bromine', '아이오딘': 'iodine', '요오드': 'iodine',

  // acids
  '염산': 'hydrochloric acid', '황산': 'sulfuric acid', '질산': 'nitric acid',
  '인산': 'phosphoric acid', '탄산': 'carbonic acid',
  '아세트산': 'acetic acid', '초산': 'acetic acid',
  '폼산': 'formic acid', '개미산': 'formic acid',
  '구연산': 'citric acid', '시트르산': 'citric acid',
  '젖산': 'lactic acid', '옥살산': 'oxalic acid', '말산': 'malic acid',
  '벤조산': 'benzoic acid', '살리실산': 'salicylic acid',
  '아스코르브산': 'ascorbic acid', '비타민c': 'ascorbic acid',

  // bases / salts
  '수산화나트륨': 'sodium hydroxide', '수산화칼륨': 'potassium hydroxide',
  '수산화칼슘': 'calcium hydroxide', '수산화암모늄': 'ammonium hydroxide',
  '염화나트륨': 'sodium chloride', '소금': 'sodium chloride',
  '탄산칼슘': 'calcium carbonate', '탄산나트륨': 'sodium carbonate',
  '탄산수소나트륨': 'sodium bicarbonate', '중탄산나트륨': 'sodium bicarbonate',
  '베이킹소다': 'sodium bicarbonate',
  '황산구리': 'copper sulfate', '질산은': 'silver nitrate',
  '염화칼슘': 'calcium chloride', '황산나트륨': 'sodium sulfate',
  '염화암모늄': 'ammonium chloride', '질산칼륨': 'potassium nitrate',
  '황산암모늄': 'ammonium sulfate',

  // hydrocarbons / simple organics
  '메테인': 'methane', '메탄': 'methane',
  '에테인': 'ethane', '에탄': 'ethane',
  '프로페인': 'propane', '프로판': 'propane',
  '뷰테인': 'butane', '부탄': 'butane',
  '에텐': 'ethylene', '에틸렌': 'ethylene',
  '프로펜': 'propylene', '프로필렌': 'propylene',
  '아세틸렌': 'acetylene', '에타인': 'acetylene',
  '벤젠': 'benzene', '톨루엔': 'toluene',
  '자일렌': 'xylene', '스타이렌': 'styrene',

  // alcohols
  '메탄올': 'methanol', '메틸알코올': 'methanol',
  '에탄올': 'ethanol', '에틸알코올': 'ethanol', '알코올': 'ethanol',
  '프로판올': 'propan-2-ol', '아이소프로필알코올': 'propan-2-ol', '이소프로필알코올': 'propan-2-ol',
  '1-프로판올': 'propan-1-ol', '2-프로판올': 'propan-2-ol',
  '에틸렌글리콜': 'ethylene glycol', '글리세롤': 'glycerol', '글리세린': 'glycerol',
  '페놀': 'phenol',

  // carbonyls / others
  '아세톤': 'acetone', '폼알데하이드': 'formaldehyde', '포름알데히드': 'formaldehyde',
  '아세트알데하이드': 'acetaldehyde', '아세트알데히드': 'acetaldehyde',
  '다이에틸에터': 'diethyl ether', '에터': 'diethyl ether',
  '클로로폼': 'chloroform', '클로로포름': 'chloroform',

  // sugars / biomolecules
  '포도당': 'glucose', '글루코스': 'glucose',
  '과당': 'fructose', '프럭토스': 'fructose',
  '설탕': 'sucrose', '자당': 'sucrose', '수크로스': 'sucrose',
  '젖당': 'lactose', '락토스': 'lactose',
  '엿당': 'maltose', '맥아당': 'maltose',
  '녹말': 'starch', '전분': 'starch',
  '셀룰로스': 'cellulose', '섬유소': 'cellulose',

  // misc common
  '카페인': 'caffeine', '아스피린': 'aspirin', '나프탈렌': 'naphthalene',
};

// Once a name has resolved successfully, remember the result so searching
// it again never has to touch PubChem at all — helpful both for repeat
// visits and for riding out a stretch where PubChem itself is unreliable.
const CACHE_PREFIX = 'molecule-viewer:';

function getCached(name) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + name.trim().toLowerCase());
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function setCached(name, data) {
  try {
    localStorage.setItem(CACHE_PREFIX + name.trim().toLowerCase(), JSON.stringify(data));
  } catch (e) {
    // localStorage unavailable (private browsing, quota, etc.) — fine to skip.
  }
}

async function fetchCompound(name) {
  const cached = getCached(name);
  if (cached) return cached;

  const knownCid = KNOWN_CIDS[name.trim().toLowerCase()];
  let cid = knownCid;

  if (!cid) {
    const cidUrl = `${PUG}/compound/name/${encodeURIComponent(name)}/cids/JSON`;
    const cidRes = await fetch(cidUrl);
    if (!cidRes.ok) {
      if (cidRes.status === 404) throw new Error('NOT_FOUND');
      if (cidRes.status === 503) throw new Error('BUSY');
      throw new Error('PubChem 요청 실패 (' + cidRes.status + ')');
    }
    const cidData = await cidRes.json();
    cid = cidData.IdentifierList && cidData.IdentifierList.CID && cidData.IdentifierList.CID[0];
    if (!cid) throw new Error('NOT_FOUND');
  }

  const propUrl = `${PUG}/compound/cid/${cid}/property/IUPACName,MolecularFormula,MolecularWeight,SMILES,ConnectivitySMILES/JSON`;
  const propRes = await fetch(propUrl);
  if (!propRes.ok) {
    if (propRes.status === 503) throw new Error('BUSY');
    throw new Error('속성 조회 실패 (' + propRes.status + ')');
  }
  const propData = await propRes.json();
  const props = propData.PropertyTable.Properties[0];

  const result = {
    cid,
    iupacName: props.IUPACName || '',
    formula: props.MolecularFormula || '',
    mw: props.MolecularWeight || '',
    smiles: props.SMILES || props.ConnectivitySMILES || '',
    imageUrl: `${PUG}/compound/cid/${cid}/PNG?record_type=2d&image_size=400x400`,
  };
  setCached(name, result);
  return result;
}

// ---------- UI wiring ----------

const form = document.getElementById('searchForm');
const input = document.getElementById('nameInput');
const suggestionsEl = document.getElementById('suggestions');
const statusEl = document.getElementById('status');
const resultEl = document.getElementById('result');

const resName = document.getElementById('resName');
const resFormula = document.getElementById('resFormula');
const resMw = document.getElementById('resMw');
const resCid = document.getElementById('resCid');
const skeletalOut = document.getElementById('skeletalOut');
const structuralOut = document.getElementById('structuralOut');
const lewisOut = document.getElementById('lewisOut');
const rawData = document.getElementById('rawData');

let currentName = '';
let currentLewisModel = null;
const cardStyle = { structuralOut: 'bold', lewisOut: 'bold' };

function renderStructuralAndLewis() {
  if (!currentLewisModel) return;
  try {
    structuralOut.innerHTML = renderLewisSVG(currentLewisModel, 460, 380, {
      showLonePairs: false,
      style: cardStyle.structuralOut,
    });
    lewisOut.innerHTML = renderLewisSVG(currentLewisModel, 460, 380, {
      showLonePairs: true,
      style: cardStyle.lewisOut,
    });
  } catch (e) {
    const msg = e.message === 'TOO_LARGE'
      ? '분자가 너무 커서 구조를 표시할 수 없습니다.'
      : '구조를 생성하지 못했습니다.';
    structuralOut.innerHTML = '';
    structuralOut.textContent = msg;
    lewisOut.innerHTML = '';
    lewisOut.textContent = msg;
  }
}

function setStatus(msg, isError) {
  if (!msg) { statusEl.hidden = true; return; }
  statusEl.hidden = false;
  statusEl.textContent = msg;
  statusEl.classList.toggle('error', !!isError);
}

async function search(name) {
  name = name.trim();
  if (!name) return;
  hideSuggestions();
  resultEl.hidden = true;
  setStatus('', false);
  const queryName = KOREAN_NAMES[name] || name;
  try {
    const data = await fetchCompound(queryName);

    resName.textContent = data.iupacName ? `${name} (${data.iupacName})` : name;
    resFormula.textContent = data.formula;
    resMw.textContent = data.mw ? `MW ${data.mw}` : '';
    resCid.textContent = 'CID ' + data.cid;
    currentName = queryName.trim().toLowerCase().replace(/\s+/g, '-') || 'molecule';

    try {
      skeletalOut.innerHTML = renderSkeletalSVG(data.smiles);
    } catch (e) {
      skeletalOut.innerHTML = '';
      const img = document.createElement('img');
      img.alt = 'skeletal structure';
      img.src = data.imageUrl;
      skeletalOut.appendChild(img);
    }

    try {
      currentLewisModel = buildLewisModel(data.smiles);
      renderStructuralAndLewis();
    } catch (e) {
      currentLewisModel = null;
      const msg = e.message === 'TOO_LARGE'
        ? '분자가 너무 커서 구조를 표시할 수 없습니다.'
        : '구조를 생성하지 못했습니다.';
      structuralOut.innerHTML = '';
      structuralOut.textContent = msg;
      lewisOut.innerHTML = '';
      lewisOut.textContent = msg;
    }

    rawData.textContent = `SMILES: ${data.smiles}\nCID: ${data.cid}\nMolecular Formula: ${data.formula}`;

    resultEl.hidden = false;
    setStatus('', false);
  } catch (err) {
    if (err.message === 'NOT_FOUND') {
      setStatus('"' + name + '" 물질을 PubChem에서 찾을 수 없습니다. 영문 화학물질명으로 입력해보세요.', true);
    } else if (err.message === 'BUSY') {
      setStatus('PubChem 서버가 바쁩니다. 잠시 후 다시 검색해보세요.', true);
    } else {
      setStatus('오류: ' + err.message, true);
    }
  }
}

// ---------- Name autocomplete ----------
// Helps with the "typed English, forgot the rest of the spelling" case:
// suggest real PubChem compound names as the user types, so they can pick
// one instead of finishing the spelling themselves.

let suggestDebounce = null;
let suggestItems = [];
let suggestActive = -1;

async function fetchSuggestions(query) {
  const url = `https://pubchem.ncbi.nlm.nih.gov/rest/autocomplete/compound/${encodeURIComponent(query)}/json?limit=8`;
  try {
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.dictionary_terms && data.dictionary_terms.compound) || [];
  } catch (e) {
    return [];
  }
}

function hideSuggestions() {
  suggestionsEl.hidden = true;
  suggestionsEl.innerHTML = '';
  suggestItems = [];
  suggestActive = -1;
}

function updateActiveSuggestion() {
  [...suggestionsEl.children].forEach((li, i) => li.classList.toggle('active', i === suggestActive));
}

function selectSuggestion(name) {
  input.value = name;
  search(name);
}

function renderSuggestions(list) {
  suggestItems = list;
  suggestActive = -1;
  suggestionsEl.innerHTML = '';
  if (list.length === 0) { suggestionsEl.hidden = true; return; }
  list.forEach((name) => {
    const li = document.createElement('li');
    li.textContent = name;
    // mousedown (not click) fires before the input's blur, so the
    // selection still registers even though focus moves off the input.
    li.addEventListener('mousedown', (e) => {
      e.preventDefault();
      selectSuggestion(name);
    });
    suggestionsEl.appendChild(li);
  });
  suggestionsEl.hidden = false;
}

input.addEventListener('input', () => {
  clearTimeout(suggestDebounce);
  const query = input.value.trim();
  if (query.length < 2) { hideSuggestions(); return; }
  suggestDebounce = setTimeout(async () => {
    const list = await fetchSuggestions(query);
    if (input.value.trim() === query) renderSuggestions(list);
  }, 250);
});

input.addEventListener('keydown', (e) => {
  if (suggestionsEl.hidden) return;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    suggestActive = Math.min(suggestActive + 1, suggestItems.length - 1);
    updateActiveSuggestion();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    suggestActive = Math.max(suggestActive - 1, -1);
    updateActiveSuggestion();
  } else if (e.key === 'Enter') {
    if (suggestActive >= 0) {
      e.preventDefault();
      selectSuggestion(suggestItems[suggestActive]);
    } else {
      hideSuggestions();
    }
  } else if (e.key === 'Escape') {
    hideSuggestions();
  }
});

input.addEventListener('blur', () => {
  // Delay so a suggestion's mousedown handler still gets to run first.
  setTimeout(hideSuggestions, 100);
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  search(input.value);
});

document.querySelectorAll('.chip').forEach(btn => {
  btn.addEventListener('click', () => {
    input.value = btn.dataset.name;
    search(btn.dataset.name);
  });
});

document.querySelectorAll('.mode-toggle').forEach((toggle) => {
  const target = toggle.dataset.modeTarget;
  toggle.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.classList.contains('active')) return;
      toggle.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b === btn));
      cardStyle[target] = btn.dataset.style;
      renderStructuralAndLewis();
    });
  });
});

document.querySelectorAll('.icon-btn[data-action]').forEach((btn) => {
  const originalLabel = btn.textContent;
  btn.addEventListener('click', async () => {
    const container = document.getElementById(btn.dataset.target);
    const svg = container && container.querySelector('svg');
    if (!svg) return;

    btn.disabled = true;
    try {
      if (btn.dataset.action === 'download') {
        const filename = `${currentName}-${btn.dataset.filename}`;
        await downloadSvgAsPng(svg, filename);
      } else if (btn.dataset.action === 'copy') {
        await copySvgAsPng(svg);
        btn.textContent = '복사됨!';
        setTimeout(() => { btn.textContent = originalLabel; }, 1500);
      }
    } catch (e) {
      btn.textContent = '복사 실패';
      setTimeout(() => { btn.textContent = originalLabel; }, 1500);
    } finally {
      btn.disabled = false;
    }
  });
});
