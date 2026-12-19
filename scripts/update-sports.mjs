const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (sport-hub-updater)',
      'Accept': 'application/json'
    }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

function readExisting(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  fs.writeFileSync(path.join(DATA_DIR, file), JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function parseTennisScoreboard(scoreboard, circuit) {
  const events = Array.isArray(scoreboard?.events) ? scoreboard.events : [];
  const upcoming = [];
  const results = [];
  const tournamentsMap = new Map();

  for (const ev of events) {
    const leagueName = ev?.league?.name || `${circuit} Tour`;
    const dateStr = ev?.date ? new Date(ev.date).toLocaleString('it-IT', {
      timeZone: 'Europe/Rome',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    }) : '';

    if (leagueName && !tournamentsMap.has(leagueName)) {
      tournamentsMap.set(leagueName, {
        week: 'Aggiornato',
        name: leagueName,
        city: ev?.venue?.address?.city || 'Circuito',
        cat: circuit,
        surface: 'Vedi tabellone'
      });
    }

    const groupings = Array.isArray(ev?.groupings) ? ev.groupings : [];
    for (const grp of groupings) {
      const round = grp?.grouping?.displayName || '';
      const comps = Array.isArray(grp?.competitions) ? grp.competitions : [];
      for (const c of comps) {
        const competitors = Array.isArray(c?.competitors) ? c.competitors : [];
        if (competitors.length < 2) continue;

        const p1 = competitors[0]?.athlete?.displayName || competitors[0]?.team?.displayName || 'Giocatore 1';
        const p2 = competitors[1]?.athlete?.displayName || competitors[1]?.team?.displayName || 'Giocatore 2';
        const c1 = competitors[0]?.athlete?.flag?.alt || competitors[0]?.athlete?.citizenship || '';
        const c2 = competitors[1]?.athlete?.flag?.alt || competitors[1]?.athlete?.citizenship || '';
        const isItalian = /ita|italy|italia/i.test(`${p1} ${p2} ${c1} ${c2}`);
        if (!isItalian) continue;

        const statusState = c?.status?.type?.state || '';
        const labelTourn = [leagueName, round].filter(Boolean).join(' · ');

        if (statusState === 'post') {
          const lines = competitors.map((comp) => {
            const ls = Array.isArray(comp?.linescores) ? comp.linescores.map((x) => x.value).join('-') : '';
            return ls;
          }).filter(Boolean);
          results.push({
            tourn: labelTourn,
            players: `${p1} vs ${p2}`,
            sets: lines[0] || 'Conclusa'
          });
        } else {
          upcoming.push({
            tourn: labelTourn,
            time: dateStr || 'Da definire',
            player: p1,
            opponent: p2
          });
        }
      }
    }
  }

  return {
    upcoming: upcoming.slice(0, 12),
    results: results.slice(0, 12),
    tournaments: Array.from(tournamentsMap.values()).slice(0, 8)
  };
}

async function updateTennis() {
  const prev = readExisting('tennis.json', { ATP: {}, WTA: {} });
  const out = {
    updatedAt: new Date().toISOString(),
    source: 'espn-public-scoreboard',
    ATP: {
      upcoming: prev.ATP?.upcoming || [],
      results: prev.ATP?.results || [],
      tournaments: prev.ATP?.tournaments || [],
      rankings: prev.ATP?.rankings || []
    },
    WTA: {
      upcoming: prev.WTA?.upcoming || [],
      results: prev.WTA?.results || [],
      tournaments: prev.WTA?.tournaments || [],
      rankings: prev.WTA?.rankings || []
    }
  };

  for (const [circuit, slug] of [['ATP', 'atp'], ['WTA', 'wta']]) {
    try {
      const sb = await fetchJson(`https://site.api.espn.com/apis/site/v2/sports/tennis/${slug}/scoreboard`);
      const parsed = parseTennisScoreboard(sb, circuit);
      if (parsed.upcoming.length || parsed.results.length || parsed.tournaments.length) {
        out[circuit].upcoming = parsed.upcoming;
        out[circuit].results = parsed.results;
        out[circuit].tournaments = parsed.tournaments;
      }
    } catch (err) {
      console.warn(`Tennis ${circuit} scoreboard warning:`, err.message);
    }
  }

  writeJson('tennis.json', out);
}

async function main() {
  await updateTennis();

  // Optional custom feeds via GitHub Actions Secrets / Variables (if configured later)
  if (process.env.MOTOGP_JSON_URL) {
    try {
      const m = await fetchJson(process.env.MOTOGP_JSON_URL);
      writeJson('motogp.json', { ...m, updatedAt: new Date().toISOString() });
    } catch (err) {
      console.warn('MotoGP feed warning:', err.message);
    }
  } else {
    const prevM = readExisting('motogp.json', null);
    if (prevM) writeJson('motogp.json', { ...prevM, updatedAt: new Date().toISOString() });
  }

  if (process.env.BASKET_JSON_URL) {
    try {
      const b = await fetchJson(process.env.BASKET_JSON_URL);
      writeJson('basket.json', { ...b, updatedAt: new Date().toISOString() });
    } catch (err) {
      console.warn('Basket feed warning:', err.message);
    }
  } else {
    const prevB = readExisting('basket.json', null);
    if (prevB) writeJson('basket.json', { ...prevB, updatedAt: new Date().toISOString() });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
