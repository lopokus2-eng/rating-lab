// FotMob → Rating Lab bookmarklet. Runs on a FotMob match page, collects the match header, United's lineup
// and every player's raw stats, and hands them to Rating Lab (new tab, data in the URL hash; also copied).
// Mapping to Rating Lab's stat keys happens inside Rating Lab, so the bookmarklet rarely needs reinstalling.
(async () => {
  const RL = 'https://studio.voiceofus.hu/rating-lab/';
  const say = (m) => alert('FotMob → Rating Lab\n\n' + m);
  if (!/fotmob\./.test(location.hostname)) return say('Ezt a könyvjelzőt a FotMob meccsoldalán nyomd meg (fotmob.com → a meccs).');
  const mid = ((location.href.match(/#(\d{5,})/) || location.href.match(/\/match\/(\d{5,})/) || location.href.match(/matchId=(\d{5,})/) || [])[1]) || '';
  const want = ['playerStats', 'lineup', 'general', 'header'];
  const found = {};
  const take = (o) => { if (!o || typeof o !== 'object') return; for (const k of want) if (!found[k] && o[k] && typeof o[k] === 'object') found[k] = o[k]; };
  const scan = (o, depth, seen) => {
    if (!o || typeof o !== 'object' || depth < 0 || seen.has(o)) return; seen.add(o);
    if (o.$$typeof || o.nodeType) return;               // React elements and DOM nodes
    take(o);
    if (want.every(k => found[k])) return;
    for (const k in o) { let v; try { v = o[k]; } catch (e) { continue; } if (v && typeof v === 'object') scan(v, depth - 1, seen); }
  };
  const okMatch = () => !mid || !found.general?.matchId || String(found.general.matchId) === mid;
  // 1) fresh data from FotMob's own API (same site, so no CORS): the page's embedded data can be from before
  //    the substitutions (page opened during the match) or from another page (navigated inside FotMob)
  let raw = null;
  if (mid) for (const u of ['/api/data/matchDetails?matchId=', '/api/matchDetails?matchId=']) {
    try { const r = await fetch(u + mid, { credentials: 'include', cache: 'no-store' }); if (r.ok) { const j = await r.json(); scan(j, 4, new Set()); if (found.playerStats && okMatch()) { raw = j; break; } } } catch (e) {}
  }
  if (!okMatch() || !found.playerStats) for (const k of want) delete found[k];
  // 2) server-rendered page data
  if (!found.playerStats) { try { const nd = window.__NEXT_DATA__; if (nd) scan(nd.props?.pageProps || nd, 6, new Set()); } catch (e) {}
    if (!okMatch() || !found.playerStats) for (const k of want) delete found[k]; }
  // 3) what the page is showing right now: the React tree's props
  if (!found.playerStats) {
    const seen = new Set(), fibers = new Set();
    for (const el of [...document.querySelectorAll('main *, #__next *, body > div *')].slice(0, 4000)) {
      const fk = Object.keys(el).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')); if (!fk) continue;
      let f = el[fk], n = 0;
      while (f && n++ < 40) { if (fibers.has(f)) break; fibers.add(f); scan(f.memoizedProps, 4, seen); f = f.return; }
      if (want.every(k => found[k])) break;
    }
  }
  if (!found.playerStats) return say('Nem találtam a játékos-statisztikát ezen az oldalon.\n\nNyisd meg a meccs oldalát (lejátszott meccs), frissítsd (F5), várd meg, hogy betöltődjön, és nyomd meg újra.');

  const g = found.general || {}, h = found.header || {}, T = h.teams || [];
  const home = { name: g.homeTeam?.name || T[0]?.name || '', id: g.homeTeam?.id ?? T[0]?.id, score: T[0]?.score };
  const away = { name: g.awayTeam?.name || T[1]?.name || '', id: g.awayTeam?.id ?? T[1]?.id, score: T[1]?.score };
  const isU = (t) => t && (+t.id === 10260 || /manchester united|man utd|man united/i.test(t.name || ''));
  const ut = isU(home) ? home : isU(away) ? away : null;
  if (!ut) return say('Ez nem Manchester United-meccs (vagy nem derült ki, melyik csapat a United).');
  const nm = (x) => typeof x === 'string' ? x : x?.fullName || [x?.firstName, x?.lastName].filter(Boolean).join(' ') || x?.name || '';
  // lineup: new format (homeTeam/awayTeam with starters/subs) and the older one (lineup[] with players[][])
  const L = found.lineup || {}; let starters = [], subs = [], formation = '', coach = '';
  const lt = [L.homeTeam, L.awayTeam].find(t => t && (String(t.id) === String(ut.id) || isU(t)));
  if (lt) { starters = lt.starters || []; subs = lt.subs || []; formation = lt.formation || ''; coach = nm(lt.coach?.name ?? lt.coach); }
  else if (Array.isArray(L.lineup)) { const t = L.lineup.find(t => String(t.teamId) === String(ut.id) || isU({ name: t.teamName })); if (t) { starters = (t.players || []).flat(); subs = t.bench || []; formation = t.lineup || ''; coach = nm(t.coach?.name ?? t.coach); } }
  const sIds = new Set(starters.map(p => String(p.id)));
  const lineInfo = new Map([...starters, ...subs].map(p => [String(p.id), p]));
  const subT = (li, ty) => { const e = (li?.performance?.substitutionEvents || []).find(x => x?.type === ty); const t = parseInt(e?.time, 10); return Number.isFinite(t) ? t : null; };
  const players = [];
  for (const [id, p] of Object.entries(found.playerStats)) {
    const inL = lineInfo.has(String(p.id ?? id));
    if (!p || !(inL || (p.teamId != null && String(p.teamId) === String(ut.id)))) continue;
    const st = [];
    for (const grp of p.stats || []) for (const [title, s] of Object.entries(grp.stats || {})) {
      const v = s?.stat?.value ?? s?.value; if (v === undefined || v === null || typeof v === 'object') continue;
      st.push([s?.key || '', title, v, s?.stat?.total ?? s?.total ?? null]);
    }
    const li = lineInfo.get(String(p.id ?? id)) || {};
    players.push({ id: String(p.id ?? id), name: nm(p.name) || nm(li.name), start: sIds.has(String(p.id ?? id)), gk: !!(p.isGoalkeeper || li.usualPlayingPositionId === 0 || li.role === 'Keeper'), u: li.usualPlayingPositionId ?? null, pos: li.positionId ?? null, n: li.shirtNumber ?? li.shirt ?? null, inT: subT(li, 'subIn'), outT: subT(li, 'subOut'), st });
  }
  // lineup players FotMob has no stats for yet (e.g. a sub who just came on): still pass them on with their sub times
  const have = new Set(players.map(p => p.id));
  for (const li of [...starters, ...subs]) { const id = String(li.id); if (!id || have.has(id)) continue;
    players.push({ id, name: nm(li.name) || nm(li), start: sIds.has(id), gk: li.usualPlayingPositionId === 0 || li.role === 'Keeper', u: li.usualPlayingPositionId ?? null, pos: li.positionId ?? null, n: li.shirtNumber ?? li.shirt ?? null, inT: subT(li, 'subIn'), outT: subT(li, 'subOut'), st: [] }); }
  // v4: match stats and the Premier League table, from wherever this FotMob page keeps them
  const roots = [raw, window.__NEXT_DATA__].filter(Boolean);
  const deep = (pred, maxD) => { const seen = new Set(); let hit = null;
    const go = (o, d) => { if (hit || !o || typeof o !== 'object' || d < 0 || seen.has(o) || o.$$typeof || o.nodeType) return; seen.add(o);
      try { if (pred(o)) { hit = o; return; } } catch (e) {}
      for (const k in o) { let v; try { v = o[k]; } catch (e) { continue; } if (v && typeof v === 'object') go(v, d - 1); } };
    for (const r of roots) { go(r, maxD); if (hit) break; } return hit; };
  let fibersAdded = false;
  const addFibers = () => { if (fibersAdded) return; fibersAdded = true; const fs = new Set();
    for (const el of [...document.querySelectorAll('main *, #__next *, body > div *')].slice(0, 5000)) {
      const fk = Object.keys(el).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')); if (!fk) continue;
      let f = el[fk], n = 0; while (f && n++ < 30) { if (fs.has(f)) break; fs.add(f); if (f.memoizedProps) roots.push(f.memoizedProps); f = f.return; } } };
  const isStats = (o) => (o.Periods && o.Periods.All) || (Array.isArray(o.stats) && o.stats.some(g => g && Array.isArray(g.stats) && g.stats.some(x => x && Array.isArray(x.stats) && x.stats.length === 2)));
  let sObj = deep(isStats, 9); if (!sObj) { addFibers(); sObj = deep(isStats, 7); }
  const ms = [];
  const flat = (o, d) => { if (!o || typeof o !== 'object' || d < 0) return; if (Array.isArray(o)) { o.forEach(x => flat(x, d - 1)); return; }
    if (Array.isArray(o.stats) && o.stats.length === 2 && (o.key || o.title) && o.stats.every(v => v == null || typeof v !== 'object')) { ms.push([o.key || '', o.title || '', o.stats[0], o.stats[1]]); return; }
    for (const k of ['stats', 'Periods', 'All']) if (o[k]) flat(o[k], d - 1); };
  try { flat(sObj?.Periods ? sObj : sObj, 9); } catch (e) {}
  // the table: FotMob's table API, else the Premier League table page (its rows are embedded in the HTML)
  let tbl = [], tblName = '';
  const rowsIn = (o, d) => { if (!o || typeof o !== 'object' || d < 0) return null; if (Array.isArray(o) && o.length >= 10 && o.every(r => r && typeof r === 'object' && 'pts' in r && 'name' in r)) return o; for (const k in o) { const r = rowsIn(o[k], d - 1); if (r) return r; } return null; };
  const rowsFromText = (txt) => {
    try { const r = rowsIn(JSON.parse(txt), 12); if (r) return r; } catch (e) {}
    const t2 = txt.replace(/\\"/g, '"'), out = [], seen = new Set();
    for (const m of t2.matchAll(/\{[^{}]*"scoresStr"[^{}]*\}/g)) { try { const o = JSON.parse(m[0]); const k = o.idx ?? o.name; if (o.name && 'pts' in o && !seen.has(k)) { seen.add(k); out.push(o); } } catch (e) {} if (out.length >= 20) break; }
    return out.length >= 10 ? out : null; };
  { const pr = deep(o => Array.isArray(o) && o.length === 20 && o.every(r => r && typeof r === 'object' && 'pts' in r && 'name' in r) && o.some(r => /manchester united|man utd/i.test(r.name)), 12);
    if (pr) { tbl = pr.map((x, i) => [x.idx ?? i + 1, x.name || x.shortName || '', x.played ?? '', x.wins ?? '', x.draws ?? '', x.losses ?? '', x.scoresStr || '', x.pts ?? '']); tblName = 'Premier League'; } }
  if (!tbl.length) for (const u of ['/api/tltable?leagueId=47', '/api/data/tltable?leagueId=47', '/api/leagues?id=47', '/api/data/leagues?id=47', '/leagues/47/table/premier-league', '/en/leagues/47/table/premier-league', '/leagues/47/overview/premier-league']) {
    try { const r = await fetch(u, { credentials: 'include' }); if (!r.ok) continue; const rows = rowsFromText(await r.text());
      if (rows) { tbl = rows.slice(0, 20).map((x, i) => [x.idx ?? i + 1, x.name || x.shortName || '', x.played ?? '', x.wins ?? '', x.draws ?? '', x.losses ?? '', x.scoresStr || '', x.pts ?? '']); tblName = 'Premier League'; break; } } catch (e) {}
  }
  const order = new Map([...starters, ...subs].map((p, i) => [String(p.id), i]));
  players.sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));
  const data = { fm: 1, v: 4, ms, tbl, tblName, matchId: String(g.matchId || mid || ''), home: home.name, away: away.name, hs: home.score ?? null, as: away.score ?? null, scoreStr: h.status?.scoreStr || '', comp: g.leagueName || g.parentLeagueName || '', round: g.leagueRoundName || g.matchRound || '', date: g.matchTimeUTCDate || g.matchTimeUTC || h.status?.utcTime || '', formation, coach, players };
  const json = JSON.stringify(data);
  try { await navigator.clipboard.writeText(json); } catch (e) {}
  const url = RL + '#fm=' + encodeURIComponent(json);
  const w = window.open(url, 'ratinglab');
  if (w) return;
  // popup blocked: offer a button (a click always may open a tab)
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;z-index:2147483647;right:20px;top:20px;background:#0D0E02;color:#fff;font:14px/1.4 system-ui,sans-serif;padding:16px 18px;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.5);max-width:320px';
  const p = document.createElement('div'); p.textContent = `${home.name} ${data.scoreStr || ''} ${away.name} · ${players.length} United-játékos adata kész.`;
  const b = document.createElement('button'); b.textContent = 'Megnyitás a Rating Labban';
  b.style.cssText = 'margin-top:10px;background:#DFFE02;color:#000;border:0;border-radius:6px;padding:8px 12px;font-weight:600;cursor:pointer';
  b.onclick = () => { window.open(url, 'ratinglab'); box.remove(); };
  const x = document.createElement('button'); x.textContent = '×'; x.style.cssText = 'position:absolute;right:6px;top:4px;background:none;border:0;color:#aaa;font-size:18px;cursor:pointer'; x.onclick = () => box.remove();
  box.append(p, b, x); document.body.append(box);
})();
