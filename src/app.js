'use strict';

// ─── Tauri API wrappers ────────────────────────────────────────────────────────
const { invoke } = window.__TAURI__.tauri;
const { open }   = window.__TAURI__.dialog;
const { listen } = window.__TAURI__.event;

// ─── Application state ────────────────────────────────────────────────────────
// Each disc: { path, mainTitle, chapters: [{number, duration, durationSecs}] }
let discs = [];

// Each mapping row: { discIndex, discPath, discTitle, chapter, duration, season, episode, title }
let mappings = [];

let isConverting = false;
let totalEpisodes = 0;
let doneEpisodes  = 0;

// ─── DOM references ───────────────────────────────────────────────────────────
const discList        = document.getElementById('disc-list');
const addDiscBtn      = document.getElementById('add-disc-btn');
const showNameInput   = document.getElementById('show-name');
const seasonInput     = document.getElementById('season-num');
const firstEpInput    = document.getElementById('first-episode');
const qualitySlider   = document.getElementById('quality-slider');
const qualityVal      = document.getElementById('quality-val');
const outputDirInput  = document.getElementById('output-dir');
const browseOutputBtn = document.getElementById('browse-output-btn');
const rsyncTargetInput  = document.getElementById('rsync-target');
const tmdbQueryInput    = document.getElementById('tmdb-query');
const tmdbSearchBtn     = document.getElementById('tmdb-search-btn');
const tmdbResults       = document.getElementById('tmdb-results');
const tmdbSelected      = document.getElementById('tmdb-selected');
const tmdbSelectedName  = document.getElementById('tmdb-selected-name');
const tmdbClearBtn      = document.getElementById('tmdb-clear-btn');
const seasonTabsEl      = document.getElementById('season-tabs');

const TMDB_KEY = '47ef060c8451984321a70c2a07c63bce';
const TMDB     = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p/w92';

let tmdbAllEpisodes = []; // all episodes fetched for selected show
const presetSelect    = document.getElementById('preset-select');
const applyPresetBtn  = document.getElementById('apply-preset-btn');
const importCsvBtn    = document.getElementById('import-csv-btn');
const refreshTableBtn = document.getElementById('refresh-table-btn');
const episodeTbody    = document.getElementById('episode-tbody');
const epCount         = document.getElementById('ep-count');
const startBtn        = document.getElementById('start-btn');
const cancelBtn       = document.getElementById('cancel-btn');
const statusMsg       = document.getElementById('status-msg');
const progressCard    = document.getElementById('progress-card');
const overallBar      = document.getElementById('overall-bar');
const overallLabel    = document.getElementById('overall-label');
const epProgressList  = document.getElementById('episode-progress-list');

// ─── Quality slider ────────────────────────────────────────────────────────────
qualitySlider.addEventListener('input', () => {
  qualityVal.textContent = qualitySlider.value;
});

// ─── Add disc ─────────────────────────────────────────────────────────────────
addDiscBtn.addEventListener('click', async () => {
  const path = await open({ directory: true, multiple: false, title: 'Select DVD disc directory (containing VIDEO_TS)' });
  if (!path) return;

  setStatus('Scanning disc…', '');
  addDiscBtn.disabled = true;
  try {
    const info = await invoke('scan_disc', { path });
    discs.push({ path: info.path, mainTitle: info.main_title, chapters: info.chapters });
    renderDiscList();
    rebuildMappings();
    setStatus(`Disc ${discs.length} scanned — ${info.chapters.length} chapters found.`, 'ok');
  } catch (err) {
    setStatus('Scan failed: ' + err, 'err');
  } finally {
    addDiscBtn.disabled = false;
  }
});

// ─── Remove disc ───────────────────────────────────────────────────────────────
function removeDisc(idx) {
  discs.splice(idx, 1);
  renderDiscList();
  rebuildMappings();
}

// ─── Render disc list sidebar ──────────────────────────────────────────────────
function renderDiscList() {
  discList.innerHTML = '';
  if (discs.length === 0) {
    discList.innerHTML = '<p style="color:var(--text-muted);font-size:12px">No discs added yet.</p>';
    return;
  }
  discs.forEach((disc, idx) => {
    const div = document.createElement('div');
    div.className = 'disc-item';
    div.innerHTML = `
      <span class="disc-label">D${idx + 1}</span>
      <span class="disc-path" title="${esc(disc.path)}">${esc(disc.path)}</span>
      <span class="disc-chapters">${disc.chapters.length} ch</span>
      <button class="disc-remove" title="Remove" onclick="removeDisc(${idx})">✕</button>
    `;
    discList.appendChild(div);
  });
}

// ─── Rebuild episode mapping table ────────────────────────────────────────────
// Called whenever discs, season, or firstEpisode changes.
function rebuildMappings() {
  const season  = parseInt(seasonInput.value, 10)  || 1;
  const firstEp = parseInt(firstEpInput.value, 10) || 1;

  mappings = [];
  let epNum = firstEp;

  discs.forEach((disc, dIdx) => {
    disc.chapters.forEach(ch => {
      mappings.push({
        discIndex: dIdx,
        discPath:  disc.path,
        discTitle: disc.mainTitle,
        chapter:   ch.number,
        duration:  ch.duration,
        season,
        episode:   epNum++,
        title:     `Episode ${epNum - 1}`,  // placeholder; overwritten by preset
      });
    });
  });

  renderEpisodeTable();
}

// ─── Render episode table ──────────────────────────────────────────────────────
function renderEpisodeTable() {
  episodeTbody.innerHTML = '';
  epCount.textContent = mappings.length;

  if (mappings.length === 0) {
    episodeTbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:20px">Add discs to populate episode list.</td></tr>';
    return;
  }

  const frag = document.createDocumentFragment();
  mappings.forEach((m, idx) => {
    const tr = document.createElement('tr');
    tr.dataset.idx = idx;
    tr.innerHTML = `
      <td><span class="disc-badge">D${m.discIndex + 1}</span></td>
      <td>${m.chapter}</td>
      <td class="duration-cell">${esc(m.duration)}</td>
      <td>
        <input type="number" value="${m.episode}" min="1" style="width:64px"
               onchange="updateMapping(${idx},'episode',+this.value)" />
      </td>
      <td>
        <input type="text" value="${esc(m.title)}"
               oninput="updateMapping(${idx},'title',this.value)" />
      </td>
    `;
    frag.appendChild(tr);
  });
  episodeTbody.appendChild(frag);
}

function updateMapping(idx, field, value) {
  if (mappings[idx]) mappings[idx][field] = value;
}

// ─── Season / first episode live update ───────────────────────────────────────
seasonInput.addEventListener('change',  () => { rebuildMappings(); applyPresetIfSelected(); });
firstEpInput.addEventListener('change', () => { rebuildMappings(); applyPresetIfSelected(); });
refreshTableBtn.addEventListener('click', () => { rebuildMappings(); applyPresetIfSelected(); });

function applyPresetIfSelected() {
  if (presetSelect.value) applyPreset(presetSelect.value);
}

// ─── Preset handling ──────────────────────────────────────────────────────────
applyPresetBtn.addEventListener('click', () => {
  const key = presetSelect.value;
  if (!key) { setStatus('Select a preset first.', 'warn'); return; }
  applyPreset(key);
});

function applyPreset(key) {
  const preset = PRESETS[key];
  if (!preset) return;

  // Apply show name and season
  showNameInput.value  = preset.showName;
  seasonInput.value    = preset.season;

  // Rebuild mappings with new season, then fill titles
  rebuildMappings();

  mappings.forEach(m => {
    const title = preset.titles[m.episode - 1]; // 0-indexed
    if (title) m.title = title;
  });

  renderEpisodeTable();
  setStatus(`Applied preset: ${preset.label}`, 'ok');
}

// ─── Import CSV ───────────────────────────────────────────────────────────────
importCsvBtn.addEventListener('click', async () => {
  const path = await open({
    multiple: false,
    filters: [{ name: 'CSV', extensions: ['csv', 'txt'] }],
    title: 'Import episode list CSV (episode_number, title)',
  });
  if (!path) return;

  try {
    // Read file via fetch (works with tauri custom protocol)
    const resp = await fetch(window.__TAURI__.tauri.convertFileSrc(path));
    const text = await resp.text();
    const epMap = parseEpisodeCsv(text);

    if (epMap.size === 0) {
      setStatus('CSV had no valid rows. Format: episode_number,Title', 'err');
      return;
    }

    mappings.forEach(m => {
      if (epMap.has(m.episode)) m.title = epMap.get(m.episode);
    });
    renderEpisodeTable();
    setStatus(`Imported ${epMap.size} episode titles from CSV.`, 'ok');
  } catch (err) {
    setStatus('Failed to read CSV: ' + err, 'err');
  }
});

// ─── Browse output dir ────────────────────────────────────────────────────────
browseOutputBtn.addEventListener('click', async () => {
  const path = await open({ directory: true, multiple: false, title: 'Select output directory' });
  if (path) outputDirInput.value = path;
});

// ─── Start conversion ─────────────────────────────────────────────────────────
startBtn.addEventListener('click', async () => {
  if (isConverting) return;

  // Validate
  if (mappings.length === 0) { setStatus('No episodes configured. Add discs first.', 'err'); return; }
  if (!outputDirInput.value) { setStatus('Select an output directory first.', 'err'); return; }

  // Snapshot current table values (user may have edited inline)
  const episodes = mappings.map(m => ({
    disc_path:  m.discPath,
    disc_title: m.discTitle,
    chapter:    m.chapter,
    season:     m.season,
    episode:    m.episode,
    title:      m.title,
  }));

  const rsync = rsyncTargetInput.value.trim();
  const config = {
    episodes,
    output_dir: outputDirInput.value,
    show_name:  showNameInput.value || 'Show',
    quality:    parseFloat(qualitySlider.value),
    rsync_target: rsync || null,
  };

  // Set up progress UI
  totalEpisodes = episodes.length;
  doneEpisodes  = 0;
  epProgressList.innerHTML = '';
  progressCard.style.display = '';
  overallBar.style.width     = '0%';
  overallLabel.textContent   = `0 / ${totalEpisodes}`;

  setConverting(true);
  setStatus(`Converting ${totalEpisodes} episodes…`, '');

  try {
    await invoke('convert', { config });
  } catch (err) {
    setStatus('Conversion error: ' + err, 'err');
    setConverting(false);
  }
});

// ─── Cancel ───────────────────────────────────────────────────────────────────
cancelBtn.addEventListener('click', async () => {
  if (!isConverting) return;
  cancelBtn.disabled = true;
  setStatus('Cancelling…', 'warn');
  try { await invoke('cancel_conversion'); } catch (_) {}
});

// ─── Tauri event listeners ────────────────────────────────────────────────────
listen('conversion_progress', ({ payload: ev }) => {
  updateEpisodeProgress(ev);
});

listen('conversion_done', ({ payload: ev }) => {
  setConverting(false);
  const { completed, failed, cancelled } = ev;
  if (cancelled) {
    setStatus(`Cancelled — ${completed} completed, ${failed} failed.`, 'warn');
  } else if (failed > 0) {
    setStatus(`Done — ${completed} completed, ${failed} failed.`, 'warn');
  } else {
    setStatus(`All ${completed} episodes converted successfully! ✓`, 'ok');
  }
  overallBar.style.width   = completed > 0 ? '100%' : overallBar.style.width;
  overallLabel.textContent = `${completed} / ${totalEpisodes}`;
});

// ─── Progress update helper ───────────────────────────────────────────────────
const progressRows = new Map(); // episode number → DOM row

function updateEpisodeProgress(ev) {
  const key = `${ev.season}-${ev.episode}`;
  let row = progressRows.get(key);

  if (!row) {
    row = document.createElement('div');
    row.className = 'ep-progress-row';
    row.dataset.key = key;
    row.innerHTML = `
      <div class="ep-progress-header">
        <span class="ep-num">S${String(ev.season).padStart(2,'0')}E${String(ev.episode).padStart(3,'0')}</span>
        <span class="ep-title">${esc(ev.title)}</span>
        <span class="ep-fps"></span>
        <span class="ep-eta"></span>
        <span class="ep-status-badge ${ev.status}">${ev.status}</span>
      </div>
      <div class="ep-progress-bar-bg">
        <div class="ep-progress-bar-fill" style="width:${ev.percent}%"></div>
      </div>
    `;
    epProgressList.appendChild(row);
    progressRows.set(key, row);
  }

  const badge = row.querySelector('.ep-status-badge');
  const bar   = row.querySelector('.ep-progress-bar-fill');
  const fps   = row.querySelector('.ep-fps');
  const eta   = row.querySelector('.ep-eta');

  badge.textContent = ev.status;
  badge.className   = `ep-status-badge ${ev.status}`;
  bar.style.width   = ev.percent + '%';
  bar.className     = `ep-progress-bar-fill ${ev.status}`;

  if (ev.fps > 0)  fps.textContent = `${ev.fps.toFixed(1)} fps`;
  if (ev.eta)      eta.textContent = ev.status === 'encoding' ? `ETA ${ev.eta}` : '';

  if (ev.status === 'done' || ev.status === 'skipped') {
    bar.style.width = '100%';
    fps.textContent = '';
    eta.textContent = '';
    doneEpisodes++;
    updateOverall();
    // Scroll to keep latest in view
    row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } else if (ev.status === 'error') {
    doneEpisodes++;
    updateOverall();
  }
}

function updateOverall() {
  const pct = totalEpisodes > 0 ? (doneEpisodes / totalEpisodes) * 100 : 0;
  overallBar.style.width   = pct + '%';
  overallLabel.textContent = `${doneEpisodes} / ${totalEpisodes}`;
}

// ─── UI helpers ───────────────────────────────────────────────────────────────
function setConverting(on) {
  isConverting            = on;
  startBtn.disabled       = on;
  cancelBtn.disabled      = !on;
  addDiscBtn.disabled     = on;
  applyPresetBtn.disabled = on;
  importCsvBtn.disabled   = on;
  if (!on) cancelBtn.disabled = true;
}

function setStatus(msg, cls) {
  statusMsg.textContent = msg;
  statusMsg.className   = 'status-msg' + (cls ? ' ' + cls : '');
}

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ─── TMDB search ─────────────────────────────────────────────────────────────

tmdbSearchBtn.addEventListener('click', runTmdbSearch);
tmdbQueryInput.addEventListener('keydown', e => { if (e.key === 'Enter') runTmdbSearch(); });

async function runTmdbSearch() {
  const q = tmdbQueryInput.value.trim();
  if (!q) return;
  tmdbSearchBtn.textContent = '⏳';
  tmdbSearchBtn.disabled = true;
  tmdbResults.style.display = 'none';
  try {
    const url = `${TMDB}/search/tv?query=${encodeURIComponent(q)}&api_key=${TMDB_KEY}&language=en-US&page=1`;
    const data = await fetch(url).then(r => r.json());
    renderTmdbResults(data.results || []);
  } catch(e) {
    setStatus('TMDB search failed: ' + e, 'err');
  } finally {
    tmdbSearchBtn.textContent = '\uD83D\uDD0D';
    tmdbSearchBtn.disabled = false;
  }
}

function renderTmdbResults(results) {
  tmdbResults.innerHTML = '';
  if (results.length === 0) {
    tmdbResults.innerHTML = '<p style="padding:10px;color:var(--text-muted);font-size:12px">No results found.</p>';
    tmdbResults.style.display = '';
    return;
  }
  results.slice(0, 10).forEach(show => {
    const year  = show.first_air_date ? show.first_air_date.slice(0, 4) : '';
    const thumb = show.poster_path ? `${TMDB_IMG}${show.poster_path}` : '';
    const div   = document.createElement('div');
    div.className = 'tmdb-result-item';
    div.innerHTML = `
      ${thumb
        ? `<img class="tmdb-poster" src="${esc(thumb)}" alt="" loading="lazy" />`
        : '<div class="tmdb-poster"></div>'}
      <div class="tmdb-result-info">
        <div class="tmdb-result-name">${esc(show.name)}</div>
        <div class="tmdb-result-meta">${year}</div>
      </div>`;
    div.addEventListener('click', () => selectTmdbShow(show));
    tmdbResults.appendChild(div);
  });
  tmdbResults.style.display = '';
}

async function selectTmdbShow(show) {
  tmdbResults.style.display = 'none';
  tmdbQueryInput.value = show.name;
  showNameInput.value  = show.name;
  setStatus(`Fetching episode list for "${show.name}"…`, '');

  try {
    // Get show details to know season count
    const details = await fetch(`${TMDB}/tv/${show.id}?api_key=${TMDB_KEY}&language=en-US`)
      .then(r => r.json());

    // Filter out specials (season_number 0)
    const seasons = (details.seasons || [])
      .filter(s => s.season_number > 0)
      .map(s => ({ number: s.season_number, count: s.episode_count }));

    if (seasons.length === 0) {
      setStatus('No regular seasons found for this show.', 'err');
      return;
    }

    // Fetch all seasons in parallel
    const seasonData = await Promise.all(
      seasons.map(s =>
        fetch(`${TMDB}/tv/${show.id}/season/${s.number}?api_key=${TMDB_KEY}&language=en-US`)
          .then(r => r.json())
      )
    );

    tmdbAllEpisodes = seasonData.flatMap(sd =>
      (sd.episodes || []).map(ep => ({
        season:  ep.season_number,
        episode: ep.episode_number,
        title:   ep.name || `Episode ${ep.episode_number}`,
      }))
    );

    // Render season picker
    seasonTabsEl.innerHTML = '';
    seasons.forEach(s => {
      const btn = document.createElement('button');
      btn.className    = 'season-tab';
      btn.textContent  = `S${String(s.number).padStart(2,'0')} (${s.count} eps)`;
      btn.dataset.season = s.number;
      btn.addEventListener('click', () => applyTmdbSeason(s.number));
      seasonTabsEl.appendChild(btn);
    });

    // Show selected panel
    const year = show.first_air_date ? ` (${show.first_air_date.slice(0,4)})` : '';
    tmdbSelectedName.textContent = `${show.name}${year}`;
    tmdbSelected.style.display = '';

    // Auto-apply season 1
    applyTmdbSeason(seasons[0].number);
    setStatus(`Loaded ${tmdbAllEpisodes.length} episodes from TMDB.`, 'ok');
  } catch(e) {
    setStatus('TMDB episode fetch failed: ' + e, 'err');
  }
}

function applyTmdbSeason(seasonNum) {
  // Highlight active tab
  seasonTabsEl.querySelectorAll('.season-tab').forEach(b => {
    b.classList.toggle('active', +b.dataset.season === seasonNum);
  });

  seasonInput.value = seasonNum;
  rebuildMappings();

  // Get this season's episodes in order
  const eps = tmdbAllEpisodes
    .filter(e => e.season === seasonNum)
    .sort((a, b) => a.episode - b.episode);

  // Map chapters → episode titles by position
  const startEp = parseInt(firstEpInput.value, 10) || 1;
  mappings.forEach(m => {
    const idx = m.episode - startEp;   // 0-based index
    if (idx >= 0 && idx < eps.length) {
      m.title = eps[idx].title;
    }
  });
  renderEpisodeTable();
  setStatus(`Season ${seasonNum}: ${eps.length} episode titles applied.`, 'ok');
}

tmdbClearBtn.addEventListener('click', () => {
  tmdbAllEpisodes = [];
  tmdbSelected.style.display   = 'none';
  tmdbResults.style.display    = 'none';
  tmdbQueryInput.value         = '';
  seasonTabsEl.innerHTML       = '';
  setStatus('TMDB selection cleared.', '');
});

// ─── Init ─────────────────────────────────────────────────────────────────────
renderDiscList();
renderEpisodeTable();

// Auto-apply Mr. Magoo preset as default
applyPreset('mr_magoo_1960');
setStatus('Add disc directories (D1, D2) using "+ Add Disc", then set output directory and click Start.', '');
