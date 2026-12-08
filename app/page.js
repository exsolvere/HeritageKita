'use client';
import { memo, startTransition, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { sb } from '../lib/supabase';

const STYLE = 'https://tiles.openfreemap.org/styles/liberty'; // try /styles/positron for a lighter basemap
const PAGE = 20;
const KIND = { cerita: 'Cerita', foto: 'Foto', kerusakan: 'Kerusakan', tanya: 'Tanya' };
const ST = { belum: 'Belum diverifikasi', terverifikasi: '✓ Terverifikasi', ditolak: 'Ditolak' };
const ago = d => { const s = (Date.now() - new Date(d)) / 1000; return s < 3600 ? `${Math.max(1, ~~(s / 60))} mnt` : s < 86400 ? `${~~(s / 3600)} jam` : `${~~(s / 86400)} hari`; };
const userName = u => u.user_metadata?.full_name || u.email;
const login = () => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } });

const shrink = f => new Promise(res => { const i = new Image(); i.onload = () => { const k = Math.min(1, 1600 / Math.max(i.width, i.height)), c = document.createElement('canvas'); c.width = i.width * k; c.height = i.height * k; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); c.toBlob(b => res(b || f), 'image/jpeg', 0.82); }; i.onerror = () => res(f); i.src = URL.createObjectURL(f); });

/* ---------- Card: memoized, receives only primitives + stable handlers ---------- */
const Card = memo(function Card({ t, full, voted, canDel, mod, siteLabel, onSite, onVote, onOpen, onDel, onStatus, onLb }) {
  const imgs = t.images || [];
  const shownImgs = full ? imgs : imgs.slice(0, 2);
  return (
    <div className={'card' + (full ? ' full' : '')}>
      <div className="v">
        <button className={voted ? 'on' : ''} onClick={() => onVote(t)}>▲</button>{t.score}
      </div>
      <div className="b">
        <div className="m">
          <span className="f">{KIND[t.kind]}</span>
          {t.status !== 'belum' && <span className={'f ' + t.status}>{ST[t.status]}</span>}
          <span className="link" onClick={() => onSite(t.site_id)}>{siteLabel}</span>
          <span>· {t.author_name} · {ago(t.created_at)}</span>
        </div>
        <h3 style={{ cursor: full ? 'default' : 'pointer' }} onClick={() => !full && onOpen(t)}>{t.title}</h3>
        {t.body && <p>{full ? t.body : t.body.slice(0, 200)}</p>}
        {shownImgs.length > 0 && (
          <div className={'ig n' + Math.min(shownImgs.length, 2)}>
            {shownImgs.map(u => <img key={u} src={u} alt="" loading="lazy" decoding="async" onClick={() => (full ? onLb(u) : onOpen(t))} />)}
          </div>
        )}
        {!full && imgs.length > 2 && <div className="m" style={{ marginTop: 4 }}>+{imgs.length - 2} foto</div>}
        <div className="m" style={{ marginTop: 6 }}>
          <button className="g" onClick={() => onOpen(t)}>💬 {t.nc} komentar</button>
          {canDel && <button className="g" onClick={() => onDel(t)}>Hapus</button>}
          {mod && ['terverifikasi', 'ditolak', 'belum'].filter(s => s !== t.status).map(s =>
            <button key={s} className="g" onClick={() => onStatus(t, s)}>{s === 'belum' ? 'Reset' : s === 'terverifikasi' ? '✓ Verifikasi' : '✕ Tolak'}</button>)}
        </div>
      </div>
    </div>
  );
});

/* ---------- Inputs own their text state so typing never re-renders the page ---------- */
function SearchBox({ sites, onPick }) {
  const [q, setQ] = useState('');
  const dq = useDeferredValue(q);
  const hits = useMemo(() => {
    const s = dq.trim().toLowerCase();
    return s ? sites.filter(x => x.name.toLowerCase().includes(s)).slice(0, 8) : [];
  }, [dq, sites]);
  return (
    <div className="sw">
      <input placeholder="Cari situs heritage" value={q} onChange={e => setQ(e.target.value)} />
      {hits.length > 0 && <div className="dd">{hits.map(s => <div key={s.id} onClick={() => { onPick(s); setQ(''); }}>{s.name}</div>)}</div>}
    </div>
  );
}

function CommentForm({ placeholder, onSubmit, autoFocus, label = 'Kirim' }) {
  const [v, setV] = useState('');
  return (
    <form className="n" onSubmit={e => { e.preventDefault(); if (v.trim()) { onSubmit(v); setV(''); } }}>
      <textarea autoFocus={autoFocus} rows={2} placeholder={placeholder} value={v} onChange={e => setV(e.target.value)} />
      <div><button disabled={!v.trim()}>{label}</button></div>
    </form>
  );
}

function PostForm({ user, siteId, onDone }) {
  const [f, setF] = useState({ kind: 'cerita', title: '', body: '' }), [files, setFiles] = useState([]), [busy, setBusy] = useState(false);
  const post = async e => {
    e.preventDefault();
    if (!user) return;
    setBusy(true);
    try {
      const stamp = Date.now();
      const images = await Promise.all(files.map(async (file, i) => {
        const path = `${user.id}/${stamp}-${i}.jpg`;
        const { error } = await sb.storage.from('photos').upload(path, await shrink(file), { contentType: 'image/jpeg' });
        if (error) throw error;
        return sb.storage.from('photos').getPublicUrl(path).data.publicUrl;
      }));
      const { error } = await sb.from('threads').insert({ site_id: siteId, ...f, images, author_name: userName(user) });
      if (error) throw error;
      onDone();
    } catch (err) {
      alert(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="n" onSubmit={post}>
      <select value={f.kind} onChange={e => setF({ ...f, kind: e.target.value })}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <input required placeholder="Judul" value={f.title} onChange={e => setF({ ...f, title: e.target.value })} />
      <textarea rows={4} placeholder="Isi (opsional)" value={f.body} onChange={e => setF({ ...f, body: e.target.value })} />
      <input type="file" accept="image/*" multiple onChange={e => setFiles([...e.target.files].slice(0, 4))} />
      <div className="m">Foto maks. 4{files.length ? ` · ${files.length} dipilih` : ''}</div>
      <div><button disabled={busy}>{busy ? 'Mengirim…' : 'Posting'}</button></div>
    </form>
  );
}

export default function Home() {
  const el = useRef(null), map = useRef(null), S = useRef({ rid: 0 });
  const [sites, setSites] = useState([]), [site, setSite] = useState(null);
  const [user, setUser] = useState(null), [mod, setMod] = useState(false);
  const [threads, setThreads] = useState([]), [mine, setMine] = useState(() => new Set()), [sort, setSort] = useState('hot'), [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState(null), [cms, setCms] = useState([]), [cmine, setCmine] = useState(() => new Set());
  const [form, setForm] = useState(false), [reply, setReply] = useState(null), [lb, setLb] = useState(null);

  const siteMap = useMemo(() => new Map(sites.map(s => [s.id, s])), [sites]);
  const siteName = id => siteMap.get(id)?.name || id;

  // latest state for stable callbacks (assign into the same object so `rid` survives)
  Object.assign(S.current, { user, mine, cmine, open, threads, siteMap });

  const clearSite = useCallback(() => {
    setSite(null);
    setOpen(null);
    setForm(false);
    map.current?.flyTo({ center: [118, -2.5], zoom: 4 });
  }, []);

  /* ---------- map + auth ---------- */
  useEffect(() => {
    sb.auth.getUser().then(({ data }) => setUser(data.user));
    const { data: s } = sb.auth.onAuthStateChange((_, ses) => setUser(ses?.user ?? null));
    const m = (map.current = new maplibregl.Map({
      container: el.current,
      style: STYLE,
      center: [118, -2.5],
      zoom: 4,
      fadeDuration: 0,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    }));
    m.addControl(new maplibregl.NavigationControl(), 'top-left');
    m.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showUserLocation: true }));

    const ctrl = new AbortController();
    const mapReady = new Promise(res => m.once('load', res));

    Promise.all([
      fetch('/heritage.json', { signal: ctrl.signal }).then(r => r.json()),
      mapReady,
    ])
      .then(([list]) => {
        if (ctrl.signal.aborted) return;
        setSites(list);

        // 3D buildings are expensive and not needed here
        m.getStyle().layers.filter(l => l.type === 'fill-extrusion').forEach(l => m.removeLayer(l.id));

        const byId = new Map(list.map(h => [String(h.id), h]));

        m.addSource('sites', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: list.map(h => ({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [h.lng, h.lat] },
              properties: { id: h.id, name: h.name },
            })),
          },
          cluster: true,
          clusterMaxZoom: 12,
          clusterRadius: 40,
        });

        m.addLayer({
          id: 'clusters',
          type: 'circle',
          source: 'sites',
          filter: ['has', 'point_count'],
          paint: {
            'circle-color': '#d97706',
            'circle-radius': ['step', ['get', 'point_count'], 16, 20, 22, 100, 28],
            'circle-stroke-width': 2,
            'circle-stroke-color': '#fff',
          },
        });

        m.addLayer({
          id: 'cluster-count',
          type: 'symbol',
          source: 'sites',
          filter: ['has', 'point_count'],
          layout: { 'text-field': '{point_count_abbreviated}', 'text-size': 12, 'text-font': ['Noto Sans Regular'] },
          paint: { 'text-color': '#fff' },
        });

        m.addLayer({
          id: 'unclustered-point',
          type: 'circle',
          source: 'sites',
          filter: ['!', ['has', 'point_count']],
          paint: {
            'circle-color': '#b45309',
            'circle-radius': 7,
            'circle-stroke-width': 2,
            'circle-stroke-color': '#fff',
          },
        });

        m.on('click', 'clusters', e => {
          const feat = e.features[0];
          const src = m.getSource('sites');
          let done = false;
          const zoomTo = z => { if (done || z == null) return; done = true; m.easeTo({ center: feat.geometry.coordinates, zoom: z }); };
          const p = src.getClusterExpansionZoom(feat.properties.cluster_id, (err, z) => { if (!err) zoomTo(z); });
          if (p && typeof p.then === 'function') p.then(zoomTo);
        });

        m.on('click', 'unclustered-point', e => {
          const hit = byId.get(String(e.features[0].properties.id));
          if (hit) { setSite(hit); setOpen(null); }
        });

        ['clusters', 'unclustered-point'].forEach(layer => {
          m.on('mouseenter', layer, () => { m.getCanvas().style.cursor = 'pointer'; });
          m.on('mouseleave', layer, () => { m.getCanvas().style.cursor = ''; });
        });
      })
      .catch(err => {
        if (err.name !== 'AbortError') console.error(err);
      });

    return () => {
      ctrl.abort();
      m.remove();
      s.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user) { setMod(false); return; }
    sb.from('mods').select('user_id').eq('user_id', user.id).then(({ data }) => setMod(!!data?.length));
  }, [user]);

  useEffect(() => {
    setShown(PAGE);
    if (site) map.current?.flyTo({ center: [site.lng, site.lat], zoom: Math.max(map.current.getZoom(), 9) });
  }, [site]);

  /* ---------- threads ---------- */
  const load = useCallback(async () => {
    const rid = ++S.current.rid;
    let r = sb.from('threads').select('*,votes(count),comments(count)').order('created_at', { ascending: false }).limit(100);
    if (site) r = r.eq('site_id', site.id);
    const { data } = await r;
    if (rid !== S.current.rid) return; // a newer load superseded this one

    // keep object identity for unchanged threads so memoized cards skip re-rendering
    const old = new Map(S.current.threads.map(x => [x.id, x]));
    const t = (data || []).map(x => {
      const n = { ...x, score: x.votes[0].count, nc: x.comments[0].count };
      const p = old.get(n.id);
      return p && p.score === n.score && p.nc === n.nc && p.status === n.status ? p : n;
    });
    startTransition(() => setThreads(t));
    setOpen(o => o && (t.find(x => x.id === o.id) || o));

    if (user) {
      const { data: v } = await sb.from('votes').select('thread_id').eq('user_id', user.id);
      if (rid === S.current.rid) setMine(new Set((v || []).map(x => x.thread_id)));
    } else setMine(new Set());
  }, [site, user]);
  S.current.load = load;

  // don't fetch + re-render the feed in the middle of a camera animation
  useEffect(() => {
    const m = map.current;
    if (m && m.isMoving()) {
      let tm;
      const run = () => { clearTimeout(tm); m.off('moveend', run); load(); };
      tm = setTimeout(run, 1500);
      m.once('moveend', run);
      return () => { clearTimeout(tm); m.off('moveend', run); };
    }
    load();
  }, [load]);

  /* ---------- comments ---------- */
  const loadCms = useCallback(async id => {
    const { data } = await sb.from('comments').select('*,comment_votes(count)').eq('thread_id', id).order('created_at');
    if (S.current.open?.id !== id) return;
    setCms((data || []).map(c => ({ ...c, score: c.comment_votes[0].count })));
    const u = S.current.user;
    if (u) { const { data: v } = await sb.from('comment_votes').select('comment_id').eq('user_id', u.id); setCmine(new Set((v || []).map(x => x.comment_id))); }
  }, []);
  useEffect(() => { if (open) loadCms(open.id); }, [open?.id, user?.id, loadCms]);

  /* ---------- stable handlers (optimistic updates, no full reloads) ---------- */
  const patchThread = useCallback((id, fn) => {
    setThreads(ts => ts.map(x => (x.id === id ? fn(x) : x)));
    setOpen(o => (o && o.id === id ? fn(o) : o));
  }, []);

  const onVote = useCallback(async t => {
    const { user, mine } = S.current;
    if (!user) return login();
    const had = mine.has(t.id);
    setMine(m => { const n = new Set(m); had ? n.delete(t.id) : n.add(t.id); return n; });
    patchThread(t.id, x => ({ ...x, score: x.score + (had ? -1 : 1) }));
    const { error } = had
      ? await sb.from('votes').delete().eq('thread_id', t.id).eq('user_id', user.id)
      : await sb.from('votes').insert({ thread_id: t.id });
    if (error) S.current.load();
  }, [patchThread]);

  const onStatus = useCallback(async (t, status) => {
    patchThread(t.id, x => ({ ...x, status }));
    const { error } = await sb.from('threads').update({ status }).eq('id', t.id);
    if (error) S.current.load();
  }, [patchThread]);

  const onDel = useCallback(async t => {
    if (!confirm('Hapus thread ini?')) return;
    const { error } = await sb.from('threads').delete().eq('id', t.id);
    if (error) return alert(error.message);
    setOpen(null);
    setThreads(ts => ts.filter(x => x.id !== t.id));
  }, []);

  const onSite = useCallback(id => {
    const s = S.current.siteMap.get(id);
    if (s) { setSite(s); setOpen(null); }
  }, []);

  const sendCm = useCallback(async (body, parent_id) => {
    const { user, open } = S.current;
    if (!user) return login();
    const { error } = await sb.from('comments').insert({ thread_id: open.id, body, parent_id, author_name: userName(user) });
    if (error) return alert(error.message);
    patchThread(open.id, x => ({ ...x, nc: x.nc + 1 }));
    loadCms(open.id);
  }, [patchThread, loadCms]);

  const delCm = useCallback(async c => {
    await sb.from('comments').delete().eq('id', c.id);
    loadCms(S.current.open.id);
    S.current.load(); // counts may change by more than one (replies)
  }, [loadCms]);

  const voteCm = useCallback(async c => {
    const { user, cmine, open } = S.current;
    if (!user) return login();
    const had = cmine.has(c.id);
    setCmine(m => { const n = new Set(m); had ? n.delete(c.id) : n.add(c.id); return n; });
    setCms(cs => cs.map(x => (x.id === c.id ? { ...x, score: x.score + (had ? -1 : 1) } : x)));
    const { error } = had
      ? await sb.from('comment_votes').delete().eq('comment_id', c.id).eq('user_id', user.id)
      : await sb.from('comment_votes').insert({ comment_id: c.id });
    if (error) loadCms(open.id);
  }, [loadCms]);

  const H = useMemo(() => ({ onSite, onVote, onOpen: setOpen, onDel, onStatus, onLb: setLb }), [onSite, onVote, onDel, onStatus]);

  /* ---------- derived ---------- */
  const byParent = useMemo(() => {
    const m = new Map();
    for (const c of cms) { const k = c.parent_id ?? null; if (!m.has(k)) m.set(k, []); m.get(k).push(c); }
    for (const a of m.values()) a.sort((a, b) => b.score - a.score || new Date(a.created_at) - new Date(b.created_at));
    return m;
  }, [cms]);
  const kids = p => byParent.get(p) || [];

  const list = useMemo(
    () => (sort === 'hot' ? [...threads].sort((a, b) => b.score - a.score || new Date(b.created_at) - new Date(a.created_at)) : threads),
    [threads, sort]
  );
  const visible = list.slice(0, shown);

  const cardFor = (t, extra) => (
    <Card key={t.id} t={t} voted={mine.has(t.id)} canDel={mod || user?.id === t.author_id} mod={mod} siteLabel={siteName(t.site_id)} {...H} {...extra} />
  );

  const cm = c => (
    <div className="cm" key={c.id}>
      <div className="m"><b>{c.author_name}</b> · {ago(c.created_at)}</div>
      <div style={{ whiteSpace: 'pre-wrap' }}>{c.body}</div>
      <div className="m">
        <button className={'g' + (cmine.has(c.id) ? ' on' : '')} onClick={() => voteCm(c)}>▲ {c.score}</button>
        <button className="g" onClick={() => (user ? setReply(r => (r === c.id ? null : c.id)) : login())}>Balas</button>
        {(mod || user?.id === c.author_id) && <button className="g" onClick={() => delCm(c)}>Hapus</button>}
      </div>
      {reply === c.id && <CommentForm autoFocus onSubmit={t => { sendCm(t, c.id); setReply(null); }} />}
      {kids(c.id).map(cm)}
    </div>
  );

  return (<>
    <header>
      <span className="logo" onClick={clearSite}>HeritageKita</span>
      <SearchBox sites={sites} onPick={s => { setSite(s); setOpen(null); }} />
      {user ? <><span className="m">{mod && '🛡 Mod · '}{userName(user)}</span><button className="g" onClick={() => sb.auth.signOut()}>Keluar</button></> : <button onClick={login}>Masuk</button>}
    </header>
    <main>
      <div id="map" ref={el} />
      <section className="feed">
        {open ? <>
          <div className="m" style={{ display: 'flex', gap: 8 }}>
            <button className="g" onClick={() => setOpen(null)}>← Kembali</button>
            {site && <button className="g" onClick={clearSite}>Semua situs</button>}
          </div>
          {cardFor(open, { full: true })}
          <CommentForm placeholder={user ? 'Tulis komentar' : 'Masuk untuk berkomentar'} onSubmit={t => sendCm(t, null)} />
          {kids(null).map(cm)}
        </> : <>
          <div className="bar">
            {site && <button className="g" onClick={clearSite}>← Semua situs</button>}
            <h2>{site ? site.name : 'Semua situs'}</h2>
            <div className="tabs"><button className={sort === 'hot' ? 'on' : ''} onClick={() => setSort('hot')}>Populer</button><button className={sort === 'new' ? 'on' : ''} onClick={() => setSort('new')}>Baru</button></div>
            {site && <button onClick={() => (user ? setForm(v => !v) : login())}>+ Thread</button>}
          </div>
          {!site && <p className="m">Pilih pin di peta untuk membuat thread di situs itu.</p>}
          {form && site && user && <PostForm user={user} siteId={site.id} onDone={() => { setForm(false); S.current.load(); }} />}
          {visible.map(t => cardFor(t))}
          {list.length > shown && <button className="g" onClick={() => setShown(n => n + PAGE)}>Muat lagi ({list.length - shown})</button>}
          {!list.length && <p className="m">Belum ada thread.</p>}
        </>}
      </section>
    </main>
    {lb && <div className="lb" onClick={() => setLb(null)}><img src={lb} alt="" /></div>}
  </>);
}