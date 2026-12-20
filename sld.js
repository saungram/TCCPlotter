/* =====================================================================
   TCC Plotter - Network: SLD / PSLD editor and short-circuit study
   ---------------------------------------------------------------------
   Loaded after the main script in index.html and shares its globals
   (project, commit, getTab, makeRelay, defaultFuse, defaultBreaker, ...).

   project.network = {
     els:   [{ id, type, x, y, rot, w?, p: {...properties}, links?: [{ tab, id, fn }] }],
     wires: [{ id, a: [x, y], b: [x, y] }],
     settings: { ... see NET_SETTINGS_DEFAULT }
   }
   Connection is by position: a terminal, wire end or point on a busbar
   that sits on the same grid point (or on a busbar / wire) is joined.

   Short-circuit study: IEC 60909-0 equivalent voltage source at the
   fault (c·Un/√3), positive / negative / zero-sequence networks,
   pre-fault load currents ignored. See help section "SLD & short circuit".
   ===================================================================== */
'use strict';

const SLD_GRID = 20;
const SLD_SWITCH_Z = 1e-5;      // pu impedance used for a closed switch, so its current can be read
const SLD_TINY_Y = 1e-7;        // pu shunt admittance on every node (keeps unearthed zero-sequence networks solvable)

const NET_SETTINGS_DEFAULT = {
    sBase: '100', cMaxMv: '1.10', cMinMv: '1.00', cMaxLv: '1.05', cMinLv: '0.95', kt: false,
    view: 'psld', showFaults: true, include: true, autoAdd: true,
    updVolt: true, updUp: true, updFaults: true, updDamage: true
};
const NET_SETTING_BOOLS = ['kt', 'showFaults', 'include', 'autoAdd', 'updVolt', 'updUp', 'updFaults', 'updDamage'];

const VECTOR_GROUPS = ['Dyn11', 'Dyn1', 'Dyn5', 'Dyn7', 'YNd11', 'YNd1', 'YNd5', 'YNyn0', 'YNy0', 'Yyn0', 'Yy0', 'Dd0', 'Yd11', 'Yd1'];
const EARTH_OPTIONS = ['Solid', 'Resistance', 'Isolated'];

// Field specs for the properties panel. num = numeric input.
const NET_TYPES = {
    grid: { label: 'Grid / utility', icon: 'fa-tower-broadcast', terms: [[0, 40]],
        fields: [['name', 'Name'], ['kv', 'Nominal voltage (kV)', 'num'], ['skMax', 'Sk" maximum (MVA)', 'num'], ['skMin', 'Sk" minimum (MVA, blank = max)', 'num'],
            ['xr', 'X/R', 'num'], ['z0z1', 'Z0/Z1 (blank = 1)', 'num'], ['earthed', 'Earth-fault infeed', ['Yes', 'No']]],
        defaults: { name: 'Grid', kv: '33', skMax: '750', skMin: '', xr: '10', z0z1: '', earthed: 'Yes' } },
    gen: { label: 'Generator', icon: 'fa-gear', terms: [[0, 40]],
        fields: [['name', 'Name'], ['kv', 'Rated voltage (kV)', 'num'], ['mva', 'Rating (MVA)', 'num'], ['xd', 'X"d (%)', 'num'], ['xr', 'X/R', 'num'],
            ['earth', 'Neutral earthing', EARTH_OPTIONS], ['rn', 'Neutral resistor (Ω)', 'num'], ['x0', 'X0 (%, blank = 0.4 × X"d)', 'num']],
        defaults: { name: 'G1', kv: '11', mva: '10', xd: '15', xr: '20', earth: 'Isolated', rn: '', x0: '' } },
    motor: { label: 'Motor', icon: 'fa-fan', terms: [[0, -40]],
        fields: [['name', 'Name'], ['kv', 'Rated voltage (kV)', 'num'], ['kva', 'Rating (kVA)', 'num'], ['ilr', 'Locked rotor current (× In)', 'num'], ['rx', 'R/X (blank = IEC 60909 value)', 'num']],
        defaults: { name: 'M1', kv: '0.415', kva: '200', ilr: '6', rx: '' } },
    load: { label: 'Load', icon: 'fa-arrow-down', terms: [[0, -40]],
        fields: [['name', 'Name'], ['kva', 'Rating (kVA, drawing only)', 'num']],
        defaults: { name: 'Load', kva: '' } },
    bus: { label: 'Busbar', icon: 'fa-grip-lines', terms: [],
        fields: [['name', 'Name'], ['kv', 'Nominal voltage (kV)', 'num'], ['sub', 'Substation / switchboard']],
        defaults: { name: 'Bus', kv: '11', sub: '' } },
    tx: { label: 'Transformer', icon: 'fa-circle-half-stroke', terms: [[0, -40], [0, 40]],
        fields: [['name', 'Name'], ['mva', 'Rating (MVA)', 'num'], ['hvKv', 'HV (top) rated kV', 'num'], ['lvKv', 'LV (bottom) rated kV', 'num'],
            ['z', 'Impedance Z (%)', 'num'], ['xr', 'X/R', 'num'], ['vg', 'Vector group', VECTOR_GROUPS], ['z0z1', 'Z0/Z1 (blank = 1)', 'num'],
            ['hvEarth', 'HV neutral earthing', EARTH_OPTIONS], ['hvRn', 'HV neutral resistor (Ω)', 'num'],
            ['lvEarth', 'LV neutral earthing', EARTH_OPTIONS], ['lvRn', 'LV neutral resistor (Ω)', 'num']],
        defaults: { name: 'T1', mva: '20', hvKv: '33', lvKv: '11', z: '10', xr: '15', vg: 'Dyn11', z0z1: '', hvEarth: 'Solid', hvRn: '', lvEarth: 'Solid', lvRn: '' } },
    cable: { label: 'Cable / line', icon: 'fa-wave-square', terms: [[0, -40], [0, 40]],
        fields: [['name', 'Name'], ['desc', 'Description'], ['len', 'Length (km)', 'num'], ['runs', 'Parallel runs', 'num'],
            ['r1', 'R1 (Ω/km)', 'num'], ['x1', 'X1 (Ω/km)', 'num'], ['r0', 'R0 (Ω/km, blank = 3 × R1)', 'num'], ['x0', 'X0 (Ω/km, blank = 3 × X1)', 'num'],
            ['csa', 'Conductor size (mm², damage curve)', 'num'], ['k', 'k factor (damage curve)', 'num']],
        defaults: { name: 'C1', desc: '3c 185 mm² Cu XLPE', len: '1', runs: '1', r1: '0.128', x1: '0.105', r0: '', x0: '', csa: '185', k: '143' } },
    cb: { label: 'Circuit breaker', icon: 'fa-square', terms: [[0, -40], [0, 40]], prot: true,
        fields: [['name', 'Name'], ['closed', 'Closed', 'check']],
        defaults: { name: 'Q1', closed: true } },
    lvcb: { label: 'LV breaker (MCCB / ACB)', icon: 'fa-square-xmark', terms: [[0, -40], [0, 40]], prot: true, linkKind: 'breaker',
        fields: [['name', 'Name'], ['frame', 'Frame', ['MCCB', 'ACB']], ['closed', 'Closed', 'check']],
        defaults: { name: 'Q1', frame: 'MCCB', closed: true } },
    fuse: { label: 'Fuse', icon: 'fa-bolt', terms: [[0, -20], [0, 20]], prot: true, linkKind: 'fuse',
        fields: [['name', 'Name'], ['rating', 'Rating (A)', 'num']],
        defaults: { name: 'FU1', rating: '' } },
    sw: { label: 'Switch / isolator', icon: 'fa-toggle-on', terms: [[0, -20], [0, 20]],
        fields: [['name', 'Name'], ['closed', 'Closed', 'check']],
        defaults: { name: 'DS1', closed: true } },
    relay: { label: 'Relay', icon: 'fa-microchip', terms: [], linkKind: 'relay',
        fields: [['name', 'Name'], ['cb', 'CT / trips breaker', 'cbref'], ['funcs', 'ANSI functions (blank = from settings)']],
        defaults: { name: 'R1', cb: '', funcs: '' } }
};
const NET_PALETTE = ['grid', 'gen', 'bus', 'tx', 'cable', 'cb', 'relay', 'lvcb', 'fuse', 'sw', 'motor', 'load'];
const SERIES_TYPES = ['tx', 'cable', 'cb', 'lvcb', 'fuse', 'sw'];
const SWITCH_TYPES = ['cb', 'lvcb', 'fuse', 'sw'];

/* ---------------------------------------------------------------
   Model helpers
--------------------------------------------------------------- */
function emptyNetwork() { return { els: [], wires: [], settings: Object.assign({}, NET_SETTINGS_DEFAULT) }; }

const netNum = (v, d) => { const x = parseFloat(v); return isFinite(x) ? x : d; };
const snapG = v => Math.round(v / SLD_GRID) * SLD_GRID;

function sanitizeNetwork(n, proj) {
    const out = emptyNetwork();
    if (!n || typeof n !== 'object') return out;
    const s = n.settings || {};
    Object.keys(NET_SETTINGS_DEFAULT).forEach(k => {
        if (s[k] === undefined || s[k] === null) return;
        out.settings[k] = NET_SETTING_BOOLS.includes(k) ? !!s[k] : str(s[k]);
    });
    if (!['sld', 'psld'].includes(out.settings.view)) out.settings.view = 'psld';
    const seen = new Set();
    const okId = (id, pre) => { const v = (typeof id === 'string' && SAFE_ID.test(id) && !seen.has(id)) ? id : uid(pre); seen.add(v); return v; };
    const fin = v => (typeof v === 'number' && isFinite(v)) ? v : 0;
    (Array.isArray(n.els) ? n.els : []).forEach(e => {
        if (!e || !NET_TYPES[e.type]) return;
        const t = NET_TYPES[e.type];
        const el = { id: okId(e.id, 'nel'), type: e.type, x: snapG(fin(e.x)), y: snapG(fin(e.y)), rot: [0, 90, 180, 270].includes(e.rot) ? e.rot : 0, p: {} };
        Object.keys(t.defaults).forEach(k => {
            const v = e.p ? e.p[k] : undefined;
            if (typeof t.defaults[k] === 'boolean') el.p[k] = v === undefined ? t.defaults[k] : !!v;
            else el.p[k] = (v === undefined || v === null) ? t.defaults[k] : str(v);
        });
        if (e.type === 'bus') el.w = Math.max(SLD_GRID * 2, snapG(fin(e.w) || 200));
        if (t.linkKind) {
            el.links = [];
            (Array.isArray(e.links) ? e.links : []).forEach(l => {
                if (!l || typeof l.tab !== 'string' || typeof l.id !== 'string') return;
                el.links.push({ tab: l.tab, id: l.id, fn: l.fn === 'Earth' ? 'Earth' : 'Phase' });
            });
        }
        out.els.push(el);
    });
    (Array.isArray(n.wires) ? n.wires : []).forEach(w => {
        if (!w || !Array.isArray(w.a) || !Array.isArray(w.b)) return;
        const a = [snapG(fin(w.a[0])), snapG(fin(w.a[1]))], b = [snapG(fin(w.b[0])), snapG(fin(w.b[1]))];
        if (a[0] === b[0] && a[1] === b[1]) return;
        out.wires.push({ id: okId(w.id, 'wir'), a, b });
    });
    if (proj) pruneNetLinks(out, proj);
    return out;
}

// Drop links to tab relays / devices that no longer exist
function pruneNetLinks(net, proj) {
    const p = proj || project; let changed = false;
    net.els.forEach(el => {
        if (!el.links) return;
        const before = el.links.length;
        el.links = el.links.filter(l => !!netLinkObj(l, p));
        if (el.links.length !== before) changed = true;
    });
    return changed;
}

function netLinkObj(l, proj) {
    const tab = (proj || project).tabs.find(t => t.id === l.tab); if (!tab) return null;
    return tab.relays.find(r => r.id === l.id) || (tab.devices || []).find(d => d.id === l.id) || null;
}

function netEl(id) { return project.network.els.find(e => e.id === id); }
function netElName(el) { return el ? (el.p.name || NET_TYPES[el.type].label) : ''; }

// Absolute terminal positions of an element
function elTerms(el) {
    if (el.type === 'bus') return [];
    return NET_TYPES[el.type].terms.map(([tx, ty]) => rotPt(tx, ty, el.rot).map((v, i) => v + (i ? el.y : el.x)));
}
function rotPt(x, y, rot) {
    switch (rot) { case 90: return [-y, x]; case 180: return [-x, -y]; case 270: return [y, -x]; default: return [x, y]; }
}
function busEnds(el) { return el.rot === 90 || el.rot === 270 ? [[el.x, el.y], [el.x, el.y + el.w]] : [[el.x, el.y], [el.x + el.w, el.y]]; }

// Orthogonal route of a wire: vertical - horizontal - vertical
function wireRoute(w) {
    const [ax, ay] = w.a, [bx, by] = w.b;
    if (ax === bx || ay === by) return [w.a, w.b];
    const my = snapG((ay + by) / 2);
    if (my === ay || my === by) return [w.a, [ax, by], w.b];
    return [w.a, [ax, my], [bx, my], w.b];
}
function onSeg(p, a, b) {
    const [x, y] = p;
    if (a[0] === b[0]) return x === a[0] && y >= Math.min(a[1], b[1]) && y <= Math.max(a[1], b[1]);
    if (a[1] === b[1]) return y === a[1] && x >= Math.min(a[0], b[0]) && x <= Math.max(a[0], b[0]);
    return false;
}

/* ---------------------------------------------------------------
   Topology: terminals -> electrical nodes
--------------------------------------------------------------- */
function buildTopology(net) {
    const parent = new Map();
    const find = k => { let r = k; while (parent.get(r) !== r) r = parent.get(r); let c = k; while (parent.get(c) !== r) { const n = parent.get(c); parent.set(c, r); c = n; } return r; };
    const add = k => { if (!parent.has(k)) parent.set(k, k); return k; };
    const union = (a, b) => { const ra = find(add(a)), rb = find(add(b)); if (ra !== rb) parent.set(ra, rb); };
    const pk = p => `${p[0]},${p[1]}`;

    const points = [];   // every point that can connect
    net.els.forEach(el => elTerms(el).forEach((p, i) => { add(pk(p)); add(`t:${el.id}:${i}`); union(pk(p), `t:${el.id}:${i}`); points.push(p); }));
    net.wires.forEach(w => { union(pk(w.a), pk(w.b)); add(`w:${w.id}`); union(`w:${w.id}`, pk(w.a)); points.push(w.a, w.b); });
    // Points on busbars and on wire runs (T-joints)
    const buses = net.els.filter(e => e.type === 'bus');
    buses.forEach(b => add(`b:${b.id}`));
    const pointKeys = new Map(); points.forEach(p => pointKeys.set(pk(p), p));
    pointKeys.forEach((p, k) => {
        buses.forEach(b => { const [e1, e2] = busEnds(b); if (onSeg(p, e1, e2)) union(k, `b:${b.id}`); });
        net.wires.forEach(w => {
            const r = wireRoute(w);
            for (let i = 0; i < r.length - 1; i++) if (onSeg(p, r[i], r[i + 1])) { union(k, `w:${w.id}`); break; }
        });
    });
    // Busbars that touch end to end or cross at a point
    buses.forEach((b1, i) => buses.slice(i + 1).forEach(b2 => {
        const [a1, a2] = busEnds(b1), [c1, c2] = busEnds(b2);
        if (onSeg(c1, a1, a2) || onSeg(c2, a1, a2) || onSeg(a1, c1, c2) || onSeg(a2, c1, c2)) union(`b:${b1.id}`, `b:${b2.id}`);
    }));

    const nodeOf = new Map(); let n = 0;
    const idx = k => { const r = find(add(k)); if (!nodeOf.has(r)) nodeOf.set(r, n++); return nodeOf.get(r); };
    const termNode = {};   // elId -> [node, node]
    net.els.forEach(el => { termNode[el.id] = elTerms(el).map((_, i) => idx(`t:${el.id}:${i}`)); });
    const busNode = {}; buses.forEach(b => { busNode[b.id] = idx(`b:${b.id}`); termNode[b.id] = [busNode[b.id]]; });
    // Count how many things meet at each terminal (for "not connected" marks)
    const termUse = new Map();
    const use = k => { const r = find(add(k)); termUse.set(r, (termUse.get(r) || 0) + 1); };
    net.els.forEach(el => elTerms(el).forEach((_, i) => use(`t:${el.id}:${i}`)));
    net.wires.forEach(w => { use(pk(w.a)); use(pk(w.b)); });
    buses.forEach(b => use(`b:${b.id}`));
    const isOpenEnd = k => (termUse.get(find(add(k))) || 0) < 2;
    const openTerms = [];
    net.els.forEach(el => elTerms(el).forEach((p, i) => { if (isOpenEnd(`t:${el.id}:${i}`)) openTerms.push(p); }));
    const openWireEnds = [];
    net.wires.forEach(w => [w.a, w.b].forEach(p => { if (isOpenEnd(pk(p))) openWireEnds.push(p); }));
    return { nNodes: n, termNode, busNode, openTerms, openWireEnds };
}

/* ---------------------------------------------------------------
   Complex arithmetic (arrays [re, im])
--------------------------------------------------------------- */
const C = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1]],
    mul: (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]],
    div: (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; },
    inv: b => { const d = b[0] * b[0] + b[1] * b[1]; return [b[0] / d, -b[1] / d]; },
    abs: a => Math.hypot(a[0], a[1]),
    scale: (a, s) => [a[0] * s, a[1] * s],
    polar: (m, deg) => [m * Math.cos(deg * Math.PI / 180), m * Math.sin(deg * Math.PI / 180)]
};
// Impedance magnitude + X/R -> [R, X]
function zFromXr(z, xr) { const r = isFinite(xr) && xr > 0 ? z / Math.sqrt(1 + xr * xr) : z; return [r, isFinite(xr) && xr > 0 ? r * xr : 0]; }

// LU factorisation (partial pivoting) of a dense complex matrix, then column solves
function luFactor(A) {
    const n = A.length, piv = Array.from({ length: n }, (_, i) => i);
    for (let k = 0; k < n; k++) {
        let p = k, best = C.abs(A[k][k]);
        for (let i = k + 1; i < n; i++) { const v = C.abs(A[i][k]); if (v > best) { best = v; p = i; } }
        if (best === 0) throw new Error('singular');
        if (p !== k) { [A[p], A[k]] = [A[k], A[p]]; [piv[p], piv[k]] = [piv[k], piv[p]]; }
        const inv = C.inv(A[k][k]);
        for (let i = k + 1; i < n; i++) {
            const f = C.mul(A[i][k], inv); A[i][k] = f;
            if (f[0] === 0 && f[1] === 0) continue;
            const Ai = A[i], Ak = A[k];
            for (let j = k + 1; j < n; j++) { const a = Ak[j]; Ai[j] = [Ai[j][0] - (f[0] * a[0] - f[1] * a[1]), Ai[j][1] - (f[0] * a[1] + f[1] * a[0])]; }
        }
    }
    return { LU: A, piv, n };
}
function luSolveUnit(f, col) {
    const { LU, piv, n } = f, x = new Array(n);
    for (let i = 0; i < n; i++) x[i] = piv[i] === col ? [1, 0] : [0, 0];
    for (let i = 0; i < n; i++) { let s = x[i]; for (let j = 0; j < i; j++) s = C.sub(s, C.mul(LU[i][j], x[j])); x[i] = s; }
    for (let i = n - 1; i >= 0; i--) { let s = x[i]; for (let j = i + 1; j < n; j++) s = C.sub(s, C.mul(LU[i][j], x[j])); x[i] = C.div(s, LU[i][i]); }
    return x;
}

/* ---------------------------------------------------------------
   Short-circuit study
--------------------------------------------------------------- */
function parseVg(vg) {
    const m = /^(YN|Y|D|ZN|Z)(yn|y|d|zn|z)(\d+)$/.exec(vg || '');
    if (!m) return { hv: 'D', lv: 'yn', clock: 11 };
    return { hv: m[1], lv: m[2], clock: +m[3] };
}
const isDeltaStar = vg => { const g = parseVg(vg); return (g.hv === 'D') !== (g.lv === 'd'); };

function analyseNetwork(net) {
    const S = net.settings, Sb = netNum(S.sBase, 100) || 100;
    const topo = buildTopology(net);
    const N = topo.nNodes, warnings = [];
    const kv = new Array(N).fill(NaN), kvSrc = new Array(N).fill('');
    const els = net.els, byId = {}; els.forEach(e => byId[e.id] = e);

    // --- node voltages: seed from busbars, sources, transformer windings; spread across cables / switches
    const setKv = (n, v, who) => {
        if (n === undefined || !(v > 0)) return;
        if (isNaN(kv[n])) { kv[n] = v; kvSrc[n] = who; }
        else if (Math.abs(kv[n] - v) / v > 0.15) warnings.push(`${who} is rated ${v} kV but is connected where ${kvSrc[n]} sets ${kv[n]} kV.`);
    };
    els.forEach(e => {
        const t = topo.termNode[e.id];
        if (e.type === 'bus') setKv(t[0], netNum(e.p.kv, NaN), netElName(e));
    });
    els.forEach(e => {
        const t = topo.termNode[e.id];
        if (['grid', 'gen', 'motor'].includes(e.type)) setKv(t[0], netNum(e.p.kv, NaN), netElName(e));
        if (e.type === 'tx') { setKv(t[0], netNum(e.p.hvKv, NaN), netElName(e) + ' HV'); setKv(t[1], netNum(e.p.lvKv, NaN), netElName(e) + ' LV'); }
    });
    const sameKv = els.filter(e => e.type === 'cable' || SWITCH_TYPES.includes(e.type));
    for (let pass = 0; pass < N + 1; pass++) {
        let changed = false;
        sameKv.forEach(e => {
            const [a, b] = topo.termNode[e.id];
            if (isNaN(kv[a]) && !isNaN(kv[b])) { kv[a] = kv[b]; kvSrc[a] = kvSrc[b]; changed = true; }
            else if (!isNaN(kv[a]) && isNaN(kv[b])) { kv[b] = kv[a]; kvSrc[b] = kvSrc[a]; changed = true; }
        });
        if (!changed) break;
    }
    sameKv.forEach(e => {
        const [a, b] = topo.termNode[e.id];
        if (kv[a] > 0 && kv[b] > 0 && Math.abs(kv[a] - kv[b]) / kv[a] > 0.15) warnings.push(`${netElName(e)} joins ${kvSrc[a]} (${kv[a]} kV) to ${kvSrc[b]} (${kv[b]} kV).`);
    });
    const zb = n => kv[n] * kv[n] / Sb;
    const cOf = (n, which) => kv[n] <= 1 ? netNum(which === 'max' ? S.cMaxLv : S.cMinLv, which === 'max' ? 1.05 : 0.95) : netNum(which === 'max' ? S.cMaxMv : S.cMinMv, which === 'max' ? 1.1 : 1.0);

    // --- branches and shunts in per unit
    // branch: { el, a, b, z1, z0 (null = open in zero sequence), sw }
    // shunt:  { el, n, z1max, z1min (null = absent), z0 (null = none) }
    const branches = [], shunts = [], zeroShunts = [];
    const bad = (e, why) => warnings.push(`${netElName(e)}: ${why} (left out of the study).`);
    els.forEach(e => {
        const t = topo.termNode[e.id], p = e.p;
        if (e.type === 'grid') {
            const n = t[0]; if (isNaN(kv[n])) return bad(e, 'no voltage');
            const skMax = netNum(p.skMax, NaN), skMin = netNum(p.skMin, NaN) > 0 ? netNum(p.skMin, NaN) : skMax, xr = netNum(p.xr, 10);
            if (!(skMax > 0)) return bad(e, 'Sk" must be above 0');
            const un = netNum(p.kv, kv[n]);
            const zq = (sk, c) => C.scale(zFromXr(c * un * un / sk, xr), 1 / zb(n));
            const z1max = zq(skMax, cOf(n, 'max')), z1min = zq(skMin, cOf(n, 'min'));
            const r0 = netNum(p.z0z1, 1) > 0 ? netNum(p.z0z1, 1) : 1;
            shunts.push({ el: e, n, z1max, z1min, src: true });
            if (p.earthed !== 'No') zeroShunts.push({ el: e, n, z0max: C.scale(z1max, r0), z0min: C.scale(z1min, r0) });
        } else if (e.type === 'gen') {
            const n = t[0]; if (isNaN(kv[n])) return bad(e, 'no voltage');
            const ur = netNum(p.kv, kv[n]), sr = netNum(p.mva, NaN), xd = netNum(p.xd, NaN) / 100;
            if (!(sr > 0 && xd > 0)) return bad(e, 'rating and X"d must be above 0');
            const z = C.scale(zFromXr(xd * ur * ur / sr, netNum(p.xr, 20)), 1 / zb(n));
            shunts.push({ el: e, n, z1max: z, z1min: z, src: true });
            if (p.earth !== 'Isolated') {
                const x0 = (netNum(p.x0, NaN) > 0 ? netNum(p.x0, NaN) / 100 : 0.4 * xd) * ur * ur / sr;
                const rn = p.earth === 'Resistance' ? netNum(p.rn, 0) : 0;
                const z0 = C.scale([3 * rn, x0], 1 / zb(n));
                zeroShunts.push({ el: e, n, z0max: z0, z0min: z0 });
            }
        } else if (e.type === 'motor') {
            const n = t[0]; if (isNaN(kv[n])) return bad(e, 'no voltage');
            const ur = netNum(p.kv, kv[n]), sr = netNum(p.kva, NaN) / 1000, ilr = netNum(p.ilr, 6);
            if (!(sr > 0 && ilr > 0)) return;
            const rx = netNum(p.rx, NaN) > 0 ? netNum(p.rx, NaN) : (ur <= 1 ? 0.42 : sr >= 1 ? 0.10 : 0.15);
            const z = C.scale(zFromXr(ur * ur / sr / ilr, 1 / rx), 1 / zb(n));
            shunts.push({ el: e, n, z1max: z, z1min: null, src: true, motor: true });
        } else if (e.type === 'tx') {
            const [a, b] = t; if (isNaN(kv[a]) || isNaN(kv[b])) return bad(e, 'no voltage on one side');
            const sr = netNum(p.mva, NaN), zk = netNum(p.z, NaN) / 100, lv = netNum(p.lvKv, kv[b]), xr = netNum(p.xr, 10);
            if (!(sr > 0 && zk > 0)) return bad(e, 'rating and Z must be above 0');
            let kt = 1;
            if (S.kt) { const xt = zFromXr(zk, xr)[1]; kt = 0.95 * cOf(a, 'max') / (1 + 0.6 * xt); }
            const zOhmLv = C.scale(zFromXr(zk * lv * lv / sr, xr), kt);
            const z1 = C.scale(zOhmLv, 1 / zb(b));
            const g = parseVg(p.vg), r0 = netNum(p.z0z1, 1) > 0 ? netNum(p.z0z1, 1) : 1, z0t = C.scale(z1, r0);
            const hvE = g.hv.endsWith('N') && p.hvEarth !== 'Isolated', lvE = g.lv.endsWith('n') && p.lvEarth !== 'Isolated';
            const zn = (side, n) => { const rn = (side === 'hv' ? p.hvEarth : p.lvEarth) === 'Resistance' ? netNum(side === 'hv' ? p.hvRn : p.lvRn, 0) : 0; return [3 * rn / zb(n), 0]; };
            let z0 = null;
            if (hvE && lvE) z0 = C.add(C.add(z0t, zn('hv', a)), zn('lv', b));
            else if (hvE && g.lv === 'd') zeroShunts.push({ el: e, n: a, z0max: C.add(z0t, zn('hv', a)), z0min: C.add(z0t, zn('hv', a)) });
            else if (lvE && g.hv === 'D') zeroShunts.push({ el: e, n: b, z0max: C.add(z0t, zn('lv', b)), z0min: C.add(z0t, zn('lv', b)) });
            branches.push({ el: e, a, b, z1, z0, shift: g.clock * 30 });
        } else if (e.type === 'cable') {
            const [a, b] = t; const n = !isNaN(kv[a]) ? a : b; if (isNaN(kv[n])) return bad(e, 'no voltage');
            const len = netNum(p.len, NaN), runs = Math.max(1, netNum(p.runs, 1)), r1 = netNum(p.r1, NaN), x1 = netNum(p.x1, NaN);
            if (!(len > 0) || !(r1 >= 0) || !(x1 >= 0) || r1 + x1 <= 0) return bad(e, 'length, R1 and X1 needed');
            const r0 = netNum(p.r0, NaN) >= 0 ? netNum(p.r0, NaN) : 3 * r1, x0 = netNum(p.x0, NaN) >= 0 ? netNum(p.x0, NaN) : 3 * x1;
            branches.push({ el: e, a, b, z1: C.scale([r1 * len / runs, x1 * len / runs], 1 / zb(n)), z0: C.scale([r0 * len / runs, x0 * len / runs], 1 / zb(n)) });
        } else if (SWITCH_TYPES.includes(e.type)) {
            if (e.type !== 'fuse' && !e.p.closed) return;
            const [a, b] = t;
            branches.push({ el: e, a, b, z1: [0, SLD_SWITCH_Z], z0: [0, SLD_SWITCH_Z], sw: true });
        }
    });

    // --- phase angle of each node (vector group shifts), for currents across Dy transformers
    const theta = new Array(N).fill(NaN);
    const adj = Array.from({ length: N }, () => []);
    branches.forEach((br, i) => { adj[br.a].push([i, br.b, -(br.shift || 0)]); adj[br.b].push([i, br.a, (br.shift || 0)]); });
    // --- energised nodes: reachable from a source over closed branches
    const live = new Array(N).fill(false), depth = new Array(N).fill(Infinity), via = new Array(N).fill(-1);
    const queue = [];
    shunts.filter(s => s.src && !s.motor).forEach(s => { if (!live[s.n]) { live[s.n] = true; depth[s.n] = 0; theta[s.n] = 0; queue.push(s.n); } });
    while (queue.length) {
        const u = queue.shift();
        adj[u].forEach(([bi, v, sh]) => { if (!live[v]) { live[v] = true; depth[v] = depth[u] + 1; via[v] = bi; theta[v] = theta[u] + sh; queue.push(v); } });
    }
    if (!shunts.some(s => s.src && !s.motor)) warnings.push('No source: add a Grid or Generator to run the study.');

    // --- admittance matrices over energised nodes
    const liveIdx = []; const pos = new Array(N).fill(-1);
    for (let i = 0; i < N; i++) if (live[i] && !isNaN(kv[i])) { pos[i] = liveIdx.length; liveIdx.push(i); }
    const M = liveIdx.length;
    const result = { topo, kv, live, depth, via, theta, branches, shunts, warnings, Sb, nodes: liveIdx, pos, cOf, fault: {}, ok: false };
    if (!M) return result;
    const mk = () => Array.from({ length: M }, () => Array.from({ length: M }, () => [0, 0]));
    const Y = { p1max: mk(), p1min: mk(), z0max: mk(), z0min: mk() };
    const addSeries = (Ym, a, b, z) => { const y = C.inv(z), i = pos[a], j = pos[b]; if (i < 0 || j < 0) return; Ym[i][i] = C.add(Ym[i][i], y); Ym[j][j] = C.add(Ym[j][j], y); Ym[i][j] = C.sub(Ym[i][j], y); Ym[j][i] = C.sub(Ym[j][i], y); };
    const addShunt = (Ym, a, z) => { const i = pos[a]; if (i < 0 || !z) return; Ym[i][i] = C.add(Ym[i][i], C.inv(z)); };
    branches.forEach(br => {
        addSeries(Y.p1max, br.a, br.b, br.z1); addSeries(Y.p1min, br.a, br.b, br.z1);
        if (br.z0) { addSeries(Y.z0max, br.a, br.b, br.z0); addSeries(Y.z0min, br.a, br.b, br.z0); }
    });
    shunts.forEach(s => { addShunt(Y.p1max, s.n, s.z1max); addShunt(Y.p1min, s.n, s.z1min); });
    zeroShunts.forEach(s => { addShunt(Y.z0max, s.n, s.z0max); addShunt(Y.z0min, s.n, s.z0min); });
    Object.values(Y).forEach(Ym => { for (let i = 0; i < M; i++) Ym[i][i] = C.add(Ym[i][i], [SLD_TINY_Y, 0]); });
    let LU;
    try { LU = { p1max: luFactor(Y.p1max), p1min: luFactor(Y.p1min), z0max: luFactor(Y.z0max), z0min: luFactor(Y.z0min) }; }
    catch (err) { warnings.push('The network could not be solved (check for loops of switches only).'); return result; }
    result.LU = LU;
    result.zcol = {};   // cache of Z-matrix columns: key `${case}:${node}`
    result.col = (cs, node) => { const k = `${cs}:${node}`; if (!result.zcol[k]) result.zcol[k] = luSolveUnit(LU[cs], pos[node]); return result.zcol[k]; };

    // --- fault levels at every energised node
    liveIdx.forEach(n => {
        const i = pos[n], ib = Sb * 1000 / (Math.sqrt(3) * kv[n]);   // base current, A
        const z1x = result.col('p1max', n)[i], z1n = result.col('p1min', n)[i];
        const z0x = result.col('z0max', n)[i], z0n = result.col('z0min', n)[i];
        const cmax = cOf(n, 'max'), cmin = cOf(n, 'min');
        const ik3 = cmax / C.abs(z1x) * ib, ik3min = cmin / C.abs(z1n) * ib;
        const rx = z1x[1] > 0 ? z1x[0] / z1x[1] : Infinity;
        const kappa = 1.02 + 0.98 * Math.exp(-3 * rx);
        const kB = Math.min(1.15 * kappa, kv[n] <= 1 ? 1.8 : 2.0);
        const zpe = (z1, z0) => C.add(C.scale(z1, 2), z0);
        const zeroOpen = C.abs(z0x) > 1e5;
        result.fault[n] = {
            kv: kv[n], ib, z1: z1x, xr: rx > 0 ? 1 / rx : Infinity,
            ik3, ip: kB * Math.SQRT2 * ik3, sk: Math.sqrt(3) * kv[n] * ik3 / 1000,
            ik3min, ik2min: Math.sqrt(3) / 2 * ik3min,
            ik1: zeroOpen ? 0 : 3 * cmax / C.abs(zpe(z1x, z0x)) * ib,
            ik1min: zeroOpen ? 0 : 3 * cmin / C.abs(zpe(z1n, z0n)) * ib
        };
    });
    result.ok = true;
    return result;
}

// Currents through every closed switch / fuse / breaker for one fault.
// type: '3PH' (max), 'PP' (min), 'PE' (max), 'PEmin'. Returns { elId: { I (max phase, A), I0x3 (A) } }
function deviceCurrents(res, faultNode, type) {
    if (!res.ok || res.pos[faultNode] < 0) return {};
    const k = res.pos[faultNode], useMin = type === 'PP' || type === 'PEmin';
    const p1 = useMin ? 'p1min' : 'p1max', z0c = useMin ? 'z0min' : 'z0max';
    const z1col = res.col(p1, faultNode), z0col = res.col(z0c, faultNode);
    const c = res.cOf(faultNode, useMin ? 'min' : 'max');
    const z1 = z1col[k], z0 = z0col[k];
    let I1, I2, I0;
    if (type === '3PH') { I1 = C.div([c, 0], z1); I2 = [0, 0]; I0 = [0, 0]; }
    else if (type === 'PP') { I1 = C.div([c, 0], C.scale(z1, 2)); I2 = C.scale(I1, -1); I0 = [0, 0]; }
    else { if (C.abs(z0) > 1e5) return {}; I1 = C.div([c, 0], C.add(C.scale(z1, 2), z0)); I2 = I1; I0 = I1; }
    const a = C.polar(1, 120), a2 = C.polar(1, 240);
    const out = {};
    res.branches.forEach(br => {
        if (!br.sw) return;
        const i = res.pos[br.a], j = res.pos[br.b]; if (i < 0 || j < 0) return;
        const y1 = C.inv(br.z1), y0 = C.inv(br.z0);
        // dV = -Z·I (equivalent source at the fault only)
        const d1 = C.mul(C.sub(z1col[j], z1col[i]), y1);   // positive-sequence branch current per unit injected
        const d0 = C.mul(C.sub(z0col[j], z0col[i]), y0);
        let b1 = C.mul(d1, I1), b2 = C.mul(d1, I2), b0 = C.mul(d0, I0);
        const phi = (res.theta[br.a] || 0) - (res.theta[faultNode] || 0);
        b1 = C.mul(b1, C.polar(1, phi)); b2 = C.mul(b2, C.polar(1, -phi));
        const ia = C.add(C.add(b0, b1), b2), ibp = C.add(C.add(b0, C.mul(a2, b1)), C.mul(a, b2)), ic = C.add(C.add(b0, C.mul(a, b1)), C.mul(a2, b2));
        const ibase = res.Sb * 1000 / (Math.sqrt(3) * res.kv[br.a]);
        out[br.el.id] = { I: Math.max(C.abs(ia), C.abs(ibp), C.abs(ic)) * ibase, I0x3: 3 * C.abs(b0) * ibase };
    });
    return out;
}

/* ---------------------------------------------------------------
   Topology walks used to populate TCC tabs
--------------------------------------------------------------- */
// Upstream (source-side) and downstream node of a series element
function seriesSides(res, el) {
    const t = res.topo.termNode[el.id]; if (!t || t.length < 2) return null;
    const [a, b] = t;
    if (!res.live[a] && !res.live[b]) return null;
    return res.depth[a] <= res.depth[b] ? { up: a, down: b } : { up: b, down: a };
}

// Where a protection link sits: relays sit on their breaker
function protPosition(el) {
    if (el.type === 'relay') return el.p.cb ? netEl(el.p.cb) : null;
    return el;
}

// Walk from a node towards the source; calls visit(branch) for each branch crossed. Stops when visit returns true.
function walkToSource(res, node, visit) {
    let n = node, guard = 0;
    while (n >= 0 && res.via[n] >= 0 && guard++ < 10000) {
        const br = res.branches[res.via[n]];
        if (visit(br)) return;
        n = br.a === n ? br.b : br.a;
    }
}

// First bus reached going away from the source, from a node (for "remote end" faults)
function nextBusDown(res, node, net) {
    const busAt = {}; net.els.filter(e => e.type === 'bus').forEach(b => { busAt[res.topo.busNode[b.id]] = b; });
    const seen = new Set([node]); let frontier = [node];
    for (let step = 0; step < 50 && frontier.length; step++) {
        const next = [];
        for (const u of frontier) {
            if (busAt[u]) return { bus: busAt[u], node: u };
            res.branches.forEach(br => {
                if (br.el.type === 'tx') return;
                const v = br.a === u ? br.b : br.b === u ? br.a : -1;
                if (v >= 0 && !seen.has(v) && res.depth[v] > res.depth[u]) { seen.add(v); next.push(v); }
            });
        }
        frontier = next;
    }
    return null;
}

/* ---------------------------------------------------------------
   Cached study result (recomputed after any change)
--------------------------------------------------------------- */
let netRes = null;
function netAnalysis() {
    if (!netRes) {
        try { netRes = analyseNetwork(project.network); }
        catch (err) { console.error('Short-circuit study failed', err); netRes = { ok: false, warnings: ['Study failed: ' + err.message], fault: {}, topo: buildTopology(project.network), kv: [], live: [], depth: [], via: [], branches: [] }; }
    }
    return netRes;
}
function busAtNode(res, node) { return project.network.els.find(e => e.type === 'bus' && res.topo.busNode[e.id] === node) || null; }

/* ---------------------------------------------------------------
   Links between SLD elements and TCC tab relays / devices.
   Copies of the same element and function (e.g. the F1 phase relay
   shown on two tabs) are kept identical: an edit to any copy, from
   the SLD, the relay table or a device card, is copied to the others.
--------------------------------------------------------------- */
const LINK_SKIP = ['id', 'kind', 'color', 'visible', 'upstream', 'dynUp', 'ctiOverride'];
const RELAY_COMMON = ['substation', 'model', 'sysKv'];
const linkSigs = new Map();
const linkKey = l => `${l.tab}:${l.id}`;
const syncFields = obj => Object.keys(obj).filter(k => !LINK_SKIP.includes(k));
const linkSig = obj => JSON.stringify(syncFields(obj).map(k => obj[k]));

function resetLinkSigs() {
    linkSigs.clear();
    if (!project || !project.network) return;
    project.network.els.forEach(el => (el.links || []).forEach(l => { const o = netLinkObj(l); if (o) linkSigs.set(linkKey(l), linkSig(o)); }));
}

// Called by commit() before the undo snapshot is taken. Returns the ids of tabs whose objects were changed here.
function syncNetLinks() {
    const changed = new Set();
    if (!project.network) return changed;
    if (pruneNetLinks(project.network)) netRes = null;
    project.network.els.forEach(el => {
        const links = el.links || []; if (!links.length) return;
        const members = links.map(l => ({ l, o: netLinkObj(l) })).filter(m => m.o);
        const edited = members.filter(m => linkSigs.has(linkKey(m.l)) && linkSigs.get(linkKey(m.l)) !== linkSig(m.o));
        if (edited.length) {
            const src = edited[0];
            members.forEach(m => {
                if (m === src) return;
                const fields = m.l.fn === src.l.fn ? syncFields(src.o) : (el.type === 'relay' ? RELAY_COMMON : []);
                let diff = false;
                fields.forEach(k => { if (k in m.o && m.o[k] !== src.o[k]) { m.o[k] = src.o[k]; diff = true; } });
                if (diff) changed.add(m.l.tab);
            });
        }
        members.forEach(m => linkSigs.set(linkKey(m.l), linkSig(m.o)));
    });
    return changed;
}

function refreshTabViews(tabIds) {
    tabIds.forEach(id => {
        const tab = getTab(id); if (!tab) return;
        renderRelayTable(tab); renderDevices(tab); renderFaultTable(tab); renderDamageRows(tab); refreshLinkPickers(tab);
        if (id === project.activeTabId) generatePlot();
    });
}

// Hooks called from index.html
function sldBeforeCommit() {
    const changed = syncNetLinks();
    if (changed.size) refreshTabViews(changed);
}
function sldAfterCommit() {
    netRes = null;
    clearTimeout(sldAfterCommit._t);
    sldAfterCommit._t = setTimeout(() => { renderNetCanvas(); renderNetResults(); if (!panelHasFocus()) renderNetPanel(); }, 30);
}
function panelHasFocus() { const p = document.getElementById('netPanel'); return !!(p && p.contains(document.activeElement) && document.activeElement !== p); }

function elementForObj(objId) {
    if (!project || !project.network) return null;
    return project.network.els.find(e => (e.links || []).some(l => l.id === objId)) || null;
}

function nodeKvAt(el) {
    const res = netAnalysis(), pos = protPosition(el); if (!pos) return NaN;
    const t = res.topo.termNode[pos.id]; if (!t) return NaN;
    const sides = seriesSides(res, pos);
    return sides ? res.kv[sides.up] : (t.map(n => res.kv[n]).find(v => v > 0) || NaN);
}
function substationAt(el) {
    const res = netAnalysis(), pos = protPosition(el); if (!pos) return '';
    const sides = seriesSides(res, pos); if (!sides) return '';
    let bus = busAtNode(res, sides.up);
    if (!bus) walkToSource(res, sides.up, br => { const n = res.depth[br.a] < res.depth[br.b] ? br.a : br.b; bus = busAtNode(res, n); return !!bus || br.el.type === 'tx'; });
    return bus ? (bus.p.sub || bus.p.name) : '';
}

// Create a new tab relay / device for an SLD element (or link an existing one)
function addNetLink(el, tabId, fn, existingId) {
    const tab = getTab(tabId); if (!tab || !el.links) return;
    fn = el.type === 'relay' && fn === 'Earth' ? 'Earth' : 'Phase';
    if (el.links.some(l => l.tab === tabId && l.fn === fn && (!existingId || l.id === existingId))) { showToast(`${escHtml(netElName(el))} already has a ${fn === 'Earth' ? 'earth-fault' : 'phase'} link on ${escHtml(tab.name)}.`); return; }
    const kvv = nodeKvAt(el), kvs = kvv > 0 ? String(+kvv.toFixed(4)) : '';
    const twin = el.links.map(l => ({ l, o: netLinkObj(l) })).find(m => m.o && m.l.fn === fn);
    let obj;
    if (existingId) {
        obj = tab.relays.find(r => r.id === existingId) || (tab.devices || []).find(d => d.id === existingId);
        if (!obj) return;
    } else if (el.type === 'relay') {
        const pos = protPosition(el), earth = fn === 'Earth';
        obj = makeRelay(tab.relays.length + 1, {
            substation: substationAt(el), feeder: (pos ? netElName(pos) : '') + (earth ? ' E/F' : ''), model: '', devId: el.p.name + (earth ? ' 51N' : ''),
            ct: '', sysKv: kvs, idmtPickup: earth ? '100' : '400', tms: '0.1', dmt1Pickup: '', dmt1Time: '', maxCurrent: ''
        });
        tab.relays.push(obj);
    } else {
        obj = el.type === 'fuse' ? defaultFuse(tab) : defaultBreaker(tab, el.p.frame === 'ACB' ? 'ACB' : 'MCCB');
        obj.name = el.p.name; if (kvs) obj.sysKv = kvs;
        if (el.type === 'fuse' && el.p.rating) obj.rating = el.p.rating;
        tab.devices.push(obj);
    }
    if (twin && !existingId) syncFields(twin.o).forEach(k => { if (k in obj) obj[k] = twin.o[k]; });
    el.links.push({ tab: tabId, id: obj.id, fn });
    linkSigs.set(linkKey({ tab: tabId, id: obj.id }), linkSig(obj));
    refreshTabViews([tabId]);
    commit(tabId);
    renderNetPanel();
}

function removeNetLink(el, idx) {
    if (!el.links || !el.links[idx]) return;
    el.links.splice(idx, 1);
    commit(); renderNetPanel(); renderNetCanvas();
}

/* ---------------------------------------------------------------
   Update TCC tabs from the SLD and the study
--------------------------------------------------------------- */
function faultRefFor(tab, kvv, I) {
    const c = tab.config, refs = [['Primary', c.plotKv], ['Secondary', c.plotKv2], ['Tertiary', c.plotKv3]];
    const hit = refs.find(([, v]) => parseFloat(v) > 0 && Math.abs(parseFloat(v) - kvv) / kvv < 0.02);
    if (hit) return { ref: hit[0], current: I };
    const p = parseFloat(c.plotKv);
    return { ref: 'Primary', current: p > 0 ? I * kvv / p : I };
}

function updateTabsFromSld() {
    flushFocusedInput();
    const net = project.network, S = net.settings, res = netAnalysis();
    if (!res.ok) { showToast('Run the study first: the network has no energised buses. ' + escHtml(res.warnings[0] || '')); return; }
    const counts = { tabs: 0, up: 0, faults: 0, damage: 0, volt: 0 };
    const protEls = net.els.filter(e => e.links && e.links.length);
    project.tabs.forEach(tab => {
        const here = [];
        protEls.forEach(el => el.links.forEach(l => {
            if (l.tab !== tab.id) return;
            const obj = netLinkObj(l), pos = protPosition(el);
            if (obj && pos) here.push({ el, pos, l, obj, sides: seriesSides(res, pos) });
        }));
        if (!here.length) return;
        counts.tabs++;
        const byPos = {}; here.forEach(h => (byPos[h.pos.id] = byPos[h.pos.id] || []).push(h));

        here.forEach(h => {
            if (!h.sides) return;
            const kvv = res.kv[h.sides.up];
            if (S.updVolt && kvv > 0) {
                const kvs = String(+kvv.toFixed(4));
                if (h.obj.sysKv !== kvs) { h.obj.sysKv = kvs; counts.volt++; }
                if (h.el.type === 'relay') { const sub = substationAt(h.el); if (sub && !h.obj.substation) h.obj.substation = sub; if (!h.obj.feeder) h.obj.feeder = netElName(h.pos); }
            }
            if (S.updUp) {
                let dyn = false, found = null;
                walkToSource(res, h.sides.up, br => {
                    if (br.el.type === 'tx' && isDeltaStar(br.el.p.vg)) dyn = true;
                    const c = byPos[br.el.id];
                    if (c) found = c.find(x => x.l.fn === h.l.fn) || c.find(x => x.l.fn === 'Phase') || c[0];
                    return !!found;
                });
                // With nothing linked upstream on the SLD, keep a link the user made to a device that is not on the SLD
                const keep = !found && h.obj.upstream && !elementForObj(h.obj.upstream);
                const up = found ? found.obj.id : '', dynUp = found && dyn ? 'Yes' : 'No';
                if (!keep && (h.obj.upstream !== up || h.obj.dynUp !== dynUp)) { h.obj.upstream = up; h.obj.dynUp = dynUp; counts.up++; }
            }
        });

        if (S.updFaults) {
            tab.faults = tab.faults.filter(f => f.src !== 'sld');
            const done = new Set(), added = [];
            const objs = {}; tab.relays.concat(tab.devices || []).forEach(o => { objs[o.id] = o; });
            const chainHas = (fromId, id) => { let o = objs[fromId]; const seen = new Set(); while (o && o.upstream && !seen.has(o.id)) { seen.add(o.id); if (o.upstream === id) return true; o = objs[o.upstream]; } return false; };
            const add = (where, label, I, kvv, type, obj, style) => {
                if (!(I > 0)) return;
                // A fault already listed at this busbar from a device further down the same chain covers this one
                if (added.some(a => a.where === where && a.type === type && chainHas(a.loc, obj.id))) return;
                const r = faultRefFor(tab, kvv, I);
                const f = makeFault(tab.faults.length + 1, { name: `${where} ${label} (${obj.devId || obj.name})`, ref: r.ref, current: String(Math.round(r.current)), type, loc: obj.id, style });
                f.src = 'sld'; tab.faults.push(f); added.push({ where, type, loc: obj.id }); counts.faults++;
            };
            // Most downstream devices first, so the fault list reads from the load back to the source
            here.slice().sort((a, b) => (b.sides ? res.depth[b.sides.down] : 0) - (a.sides ? res.depth[a.sides.down] : 0)).forEach(h => {
                if (!h.sides) return;
                const key = h.pos.id + ':' + h.l.fn; if (done.has(key)) return; done.add(key);
                const f = res.fault[h.sides.down]; if (!f) return;
                const bus = busAtNode(res, h.sides.up) || busAtNode(res, h.sides.down);
                const where = bus ? bus.p.name : netElName(h.pos);
                const earthy = h.l.fn === 'Earth' || h.el.type === 'fuse' || (h.el.type === 'lvcb' && h.obj.gOn);
                const rb = nextBusDown(res, h.sides.down, net), far = rb && rb.bus !== bus && res.fault[rb.node] ? { name: rb.bus.p.name, f: res.fault[rb.node] } : null;
                if (h.l.fn === 'Phase') {
                    add(where, '3ph max', f.ik3, f.kv, '3PH', h.obj, 'dash');
                    // Minimum: at the far end of the protected circuit when there is one
                    if (far) add(far.name, 'P-P min', far.f.ik2min, far.f.kv, 'PP', h.obj, 'dot');
                    else add(where, 'P-P min', f.ik2min, f.kv, 'PP', h.obj, 'dot');
                }
                if (earthy && f.ik1 > 0) {
                    add(where, 'E/F max', f.ik1, f.kv, 'PE', h.obj, 'dash');
                    if (h.l.fn === 'Earth' && far && far.f.ik1min > 0) add(far.name, 'E/F min', far.f.ik1min, far.f.kv, 'PE', h.obj, 'dot');
                }
            });
        }

        if (S.updDamage) {
            tab.grading.damage = tab.grading.damage.filter(d => d.src !== 'sld');
            net.els.filter(e => e.type === 'tx' || e.type === 'cable').forEach(e => {
                const sides = seriesSides(res, e); if (!sides) return;
                let prot = null;
                walkToSource(res, sides.up, br => { const c = byPos[br.el.id]; if (c) prot = c.find(x => x.l.fn === 'Phase') || null; return !!c; });
                if (!prot) return;
                const d = defaultDamage(e.type === 'tx' ? 'Transformer' : 'Cable');
                d.name = netElName(e); d.prot = prot.obj.id; d.src = 'sld';
                if (e.type === 'tx') { d.mva = e.p.mva; d.z = e.p.z; d.frequent = 'No'; d.color = '#8b4513'; }
                else { d.kv = String(+res.kv[sides.up].toFixed(4)); d.csa = e.p.csa; d.n = e.p.runs || '1'; d.k = e.p.k || '143'; }
                if (e.type === 'cable' && !(parseFloat(e.p.csa) > 0)) return;
                tab.grading.damage.push(d); counts.damage++;
            });
        }
        cleanLinks(tab);
    });
    if (!counts.tabs) { showToast('No SLD element is linked to a TCC tab yet. Select a relay, LV breaker or fuse on the SLD and use <b>Add to tab</b>.'); return; }
    refreshTabViews(project.tabs.map(t => t.id));
    commit();
    showToast(`Updated ${counts.tabs} tab${counts.tabs > 1 ? 's' : ''} from the SLD: ${counts.faults} fault lines, ${counts.up} upstream links changed, ${counts.damage} damage curves, ${counts.volt} voltages.`, [{ label: 'Undo', onClick: undo }]);
}

/* ---------------------------------------------------------------
   Drawing (one SVG string, used on screen and for export)
--------------------------------------------------------------- */
const CURVE_SHORT = { 'IEC Standard Inverse': 'SI', 'IEC Very Inverse': 'VI', 'IEC Extremely Inverse': 'EI', 'IEC Long Time Inverse': 'LTI',
    'IEEE Moderately Inverse': 'IEEE MI', 'IEEE Very Inverse': 'IEEE VI', 'IEEE Extremely Inverse': 'IEEE EI', 'Definite Time (DMT)': 'DT' };
const kA = v => (v >= 100000 ? (v / 1000).toFixed(0) : v >= 10000 ? (v / 1000).toFixed(1) : (v / 1000).toFixed(2));
const fmtNum = v => { const x = parseFloat(v); return isFinite(x) ? String(+x.toPrecision(4)) : v; };

function relayFunctions(el) {
    if (el.p.funcs) return el.p.funcs;
    const parts = [];
    (el.links || []).forEach(l => {
        const r = netLinkObj(l); if (!r || r.kind) return;
        const n = l.fn === 'Earth' ? 'N' : '';
        const f = [];
        if (parseFloat(r.dmt1Pickup) > 0 || parseFloat(r.dmt2Pickup) > 0) f.push('50' + n);
        if (parseFloat(r.idmtPickup) > 0) f.push('51' + n);
        if (f.length) parts.push(f.join('/'));
    });
    return [...new Set(parts)].join(', ') || (el.links && el.links.length ? '' : 'not linked');
}
function relayLines(el) {
    const lines = [];
    const seen = new Set();
    (el.links || []).forEach(l => {
        const r = netLinkObj(l); if (!r || r.kind || seen.has(l.fn)) return; seen.add(l.fn);
        const n = l.fn === 'Earth' ? 'N' : '';
        let s = '';
        if (parseFloat(r.idmtPickup) > 0) s += `51${n} ${CURVE_SHORT[r.curveType] || ''} ${fmtNum(r.idmtPickup)} A ${r.curveType === 'Definite Time (DMT)' ? fmtNum(r.tms) + ' s' : '×' + fmtNum(r.tms)}`;
        if (parseFloat(r.dmt1Pickup) > 0) s += `${s ? ', ' : ''}50${n} ${fmtNum(r.dmt1Pickup)} A ${fmtNum(r.dmt1Time)} s`;
        if (s) lines.push(s);
    });
    return lines;
}
function lvcbLines(el) {
    const d = (el.links || []).map(l => netLinkObj(l)).find(o => o && o.kind === 'breaker'); if (!d) return [];
    const a = breakerAmps(d), f = v => v >= 10000 ? (v / 1000).toFixed(1) + ' kA' : Math.round(v) + ' A';
    const l1 = [], l2 = [];
    if (d.lOn) l1.push(`Ir ${f(a.Ir)}`);
    if (d.sOn) l1.push(`Isd ${f(a.Isd)}/${fmtNum(d.tsd)} s`);
    if (d.iOn) l2.push(`Ii ${f(a.Ii)}`);
    if (d.gOn) l2.push(`Ig ${f(a.Ig)}/${fmtNum(d.tg)} s`);
    return [`${d.frame} ${fmtNum(d.In)} A  ${['L', 'S', 'I', 'G'].filter((x, i) => d[['lOn', 'sOn', 'iOn', 'gOn'][i]]).join('')}`, l1.join(', '), l2.join(', ')].filter(Boolean);
}
function earthText(p, side) {
    const e = side === 'hv' ? p.hvEarth : p.lvEarth, rn = side === 'hv' ? p.hvRn : p.lvRn;
    return e === 'Resistance' ? `${side.toUpperCase()} NER ${fmtNum(rn)} Ω` : e === 'Isolated' ? `${side.toUpperCase()} unearthed` : '';
}

function elLabelLines(el, psld) {
    const p = el.p;
    switch (el.type) {
        case 'grid': return [[p.name, 1], [`${fmtNum(p.kv)} kV, Sk" ${fmtNum(p.skMax)} MVA`], [`X/R ${fmtNum(p.xr)}${p.skMin ? `, min ${fmtNum(p.skMin)} MVA` : ''}`]];
        case 'gen': return [[p.name, 1], [`${fmtNum(p.mva)} MVA ${fmtNum(p.kv)} kV`], [`X"d ${fmtNum(p.xd)} %`]];
        case 'motor': return [[p.name, 1], [`${fmtNum(p.kva)} kVA ${fmtNum(p.kv)} kV`]];
        case 'load': return [[p.name, 1]].concat(p.kva ? [[`${fmtNum(p.kva)} kVA`]] : []);
        case 'tx': {
            const g = parseVg(p.vg), out = [[p.name, 1], [`${fmtNum(p.mva)} MVA ${fmtNum(p.hvKv)}/${fmtNum(p.lvKv)} kV`], [`${p.vg}, Z ${fmtNum(p.z)} %`]];
            const e = [g.hv.endsWith('N') ? earthText(p, 'hv') : '', g.lv.endsWith('n') ? earthText(p, 'lv') : ''].filter(Boolean).join(', ');
            if (e) out.push([e]);
            return out;
        }
        case 'cable': return [[p.name, 1], [p.desc], [`${fmtNum(p.len)} km${parseFloat(p.runs) > 1 ? ` × ${fmtNum(p.runs)} runs` : ''}`]].filter(l => l[0]);
        case 'cb': return [[p.name + (p.closed ? '' : '  (open)'), 1]];
        case 'sw': return [[p.name + (p.closed ? '' : '  (open)'), 1]];
        case 'fuse': {
            const d = (el.links || []).map(l => netLinkObj(l)).find(Boolean);
            const rating = (d && d.rating) || p.rating;
            return [[p.name, 1]].concat(rating ? [[`${fmtNum(rating)} A fuse`]] : []);
        }
        case 'lvcb': return [[p.name + (p.closed ? '' : '  (open)'), 1]].concat(psld ? lvcbLines(el).map(t => [t, 0, 'prot']) : [[p.frame]]);
        default: return [[p.name, 1]];
    }
}

const svgEsc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function textBlock(x, y, lines, anchor) {
    return lines.map((l, i) => `<text x="${x}" y="${y + i * 13}" class="t${l[1] ? ' tb' : ''}${l[2] ? (l[2] === 'prot' ? ' tp' : ' ' + l[2]) : ''}" text-anchor="${anchor || 'start'}">${svgEsc(l[0])}</text>`).join('');
}

function symbolSvg(el, psld) {
    const p = el.p;
    switch (el.type) {
        case 'grid': return '<rect x="-16" y="-16" width="32" height="32" class="k"/><path d="M-16,-6 L-6,-16 M-16,6 L6,-16 M-16,16 L16,-16 M-6,16 L16,-6 M6,16 L16,6" class="k thin"/><line x1="0" y1="16" x2="0" y2="40" class="k"/>';
        case 'gen': return '<circle r="16" class="k"/><path d="M-8,0 q4,-8 8,0 t8,0" class="k"/><line x1="0" y1="16" x2="0" y2="40" class="k"/>';
        case 'motor': return '<circle r="16" class="k"/><text x="0" y="5" class="t tb" text-anchor="middle">M</text><line x1="0" y1="-40" x2="0" y2="-16" class="k"/>';
        case 'load': return '<line x1="0" y1="-40" x2="0" y2="2" class="k"/><path d="M-8,2 L8,2 L0,16 Z" class="f"/>';
        case 'tx': {
            const g = parseVg(p.vg);
            const wind = (cy, w) => w.startsWith('D') || w.startsWith('d')
                ? `<path d="M-6,${cy + 4} L6,${cy + 4} L0,${cy - 6} Z" class="k thin"/>`
                : `<path d="M0,${cy} L0,${cy + 6} M0,${cy} L-5,${cy - 4} M0,${cy} L5,${cy - 4}" class="k thin"/>`;
            return '<line x1="0" y1="-40" x2="0" y2="-25" class="k"/><circle cy="-10" r="15" class="k"/><circle cy="10" r="15" class="k"/><line x1="0" y1="25" x2="0" y2="40" class="k"/>'
                + wind(-14, g.hv) + wind(14, g.lv)
                + (psld && g.lv.endsWith('n') && p.lvEarth !== 'Isolated' ? `<path d="M-15,10 L-26,10 L-26,22 M-32,22 L-20,22 M-30,25 L-22,25 M-28,28 L-24,28" class="k thin"/>${p.lvEarth === 'Resistance' ? '<rect x="-30" y="12" width="8" height="7" class="k thin bgf"/>' : ''}` : '')
                + (psld && g.hv.endsWith('N') && p.hvEarth !== 'Isolated' ? `<path d="M-15,-10 L-26,-10 L-26,-22 M-32,-22 L-20,-22 M-30,-25 L-22,-25 M-28,-28 L-24,-28" class="k thin"/>` : '');
        }
        case 'cable': return '<line x1="0" y1="-40" x2="0" y2="40" class="k"/><path d="M-7,-8 L7,-2 M-7,2 L7,8" class="k thin"/>';
        case 'cb': return `<line x1="0" y1="-40" x2="0" y2="-8" class="k"/><rect x="-8" y="-8" width="16" height="16" class="${p.closed ? 'f' : 'k'}"/><line x1="0" y1="8" x2="0" y2="40" class="k"/>`;
        case 'lvcb': return `<line x1="0" y1="-40" x2="0" y2="-10" class="k"/><rect x="-8" y="-10" width="16" height="20" class="k${p.closed ? '' : ' dash'}"/><path d="M-5,-5 L5,5 M5,-5 L-5,5" class="k thin"/><line x1="0" y1="10" x2="0" y2="40" class="k"/>`;
        case 'fuse': return '<line x1="0" y1="-20" x2="0" y2="20" class="k"/><rect x="-5" y="-12" width="10" height="24" class="k bgf"/><line x1="0" y1="-12" x2="0" y2="12" class="k thin"/>';
        case 'sw': return p.closed
            ? '<line x1="0" y1="-20" x2="0" y2="20" class="k"/><line x1="-5" y1="-10" x2="5" y2="-10" class="k"/>'
            : '<line x1="0" y1="-20" x2="0" y2="-10" class="k"/><line x1="-5" y1="-10" x2="5" y2="-10" class="k"/><line x1="0" y1="10" x2="-10" y2="-8" class="k"/><line x1="0" y1="10" x2="0" y2="20" class="k"/>';
        default: return '';
    }
}
const TYPE_EXTENT = { grid: [-18, 40], gen: [-18, 40], motor: [-40, 18], load: [-40, 18], tx: [-40, 40], cable: [-40, 40], cb: [-40, 40], lvcb: [-40, 40], fuse: [-20, 20], sw: [-20, 20] };

function relayBox(el) {
    const lines = [[el.p.name, 1, 'prot']];
    const fn = relayFunctions(el), ctObj = (el.links || []).map(l => netLinkObj(l)).find(o => o && o.ct);
    lines.push([[fn, ctObj ? `CT ${ctObj.ct}` : ''].filter(Boolean).join('  '), 0, 'prot']);
    relayLines(el).forEach(t => lines.push([t, 0, 'prot']));
    const w = Math.max(70, ...lines.map(l => l[0].length * 6 + 12)), h = 8 + lines.length * 13;
    return { lines, w, h };
}

// opts: { psld, ui (selection etc.), res (study result) }
function networkSvgBody(net, opts) {
    const psld = opts.psld, ui = opts.ui, res = opts.res, showF = opts.showFaults && res && res.ok;
    const out = [];
    // Wires
    net.wires.forEach(w => {
        const d = 'M' + wireRoute(w).map(p => p.join(',')).join(' L');
        const sel = ui && ui.selWires.has(w.id);
        out.push(`<path d="${d}" class="k wire${sel ? ' sel' : ''}"/>`);
        if (ui) out.push(`<path d="${d}" class="hit" data-wire="${w.id}"/>`);
    });
    // Busbars
    net.els.filter(e => e.type === 'bus').forEach(b => {
        const [a, c] = busEnds(b), sel = ui && ui.sel.has(b.id), vert = a[0] === c[0];
        out.push(`<g data-id="${b.id}"><line x1="${a[0]}" y1="${a[1]}" x2="${c[0]}" y2="${c[1]}" class="bus${sel ? ' sel' : ''}"/>`);
        if (ui) out.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${c[0]}" y2="${c[1]}" class="hit" style="stroke-width:14"/>`);
        const lines = [[b.p.name, 1], [`${fmtNum(b.p.kv)} kV${b.p.sub && b.p.sub !== b.p.name ? ' · ' + b.p.sub : ''}`]];
        const f = showF ? res.fault[res.topo.busNode[b.id]] : null;
        if (f) { lines.push([`Ik" ${kA(f.ik3)} kA  (min ${kA(f.ik3min)})`, 0, 'flt']); lines.push([`Ik1 ${f.ik1 > 0 ? kA(f.ik1) + ' kA' : 'n/a (unearthed)'}  X/R ${isFinite(f.xr) ? f.xr.toFixed(1) : '-'}`, 0, 'flt']); }
        out.push(vert ? textBlock(a[0] + 10, a[1] - 6 - (lines.length - 1) * 13, lines) : textBlock(a[0] - 8, a[1] + 4, lines, 'end'));
        out.push('</g>');
        if (ui && sel) [a, c].forEach((pt, i) => out.push(`<rect x="${pt[0] - 5}" y="${pt[1] - 5}" width="10" height="10" class="handle" data-h="bus:${b.id}:${i}"/>`));
    });
    // Other elements
    net.els.filter(e => e.type !== 'bus' && e.type !== 'relay').forEach(el => {
        const sel = ui && ui.sel.has(el.id), [y0, y1] = TYPE_EXTENT[el.type] || [-20, 20];
        out.push(`<g data-id="${el.id}" class="${sel ? 'sel' : ''}"><g transform="translate(${el.x},${el.y}) rotate(${el.rot})">`);
        if (ui) out.push(`<rect x="-16" y="${y0}" width="32" height="${y1 - y0}" class="hit"/>`);
        if (sel) out.push(`<rect x="-20" y="${y0 - 4}" width="40" height="${y1 - y0 + 8}" class="selbox"/>`);
        out.push(symbolSvg(el, psld));
        // CT on breakers that have a relay (PSLD)
        if (psld && el.type === 'cb' && net.els.some(r => r.type === 'relay' && r.p.cb === el.id)) out.push('<circle cy="22" r="6" class="ct"/>');
        out.push('</g>');
        const lines = elLabelLines(el, psld), horiz = el.rot === 90 || el.rot === 270;
        out.push(horiz ? textBlock(el.x, el.y - 22 - (lines.length - 1) * 13, lines, 'middle') : textBlock(el.x + 22, el.y - 2 - (lines.length - 1) * 6.5, lines));
        out.push('</g>');
    });
    // Relays (PSLD only on export; dimmed in SLD view on screen so they can still be edited)
    net.els.filter(e => e.type === 'relay').forEach(el => {
        if (!psld && !ui) return;
        const sel = ui && ui.sel.has(el.id), box = relayBox(el), cb = el.p.cb ? netEl(el.p.cb) : null;
        out.push(`<g data-id="${el.id}" class="relay${psld ? '' : ' faded'}${sel ? ' sel' : ''}">`);
        if (cb) {
            const cx = cb.x + rotPt(0, cb.type === 'cb' ? 22 : 0, cb.rot)[0], cy = cb.y + rotPt(0, cb.type === 'cb' ? 22 : 0, cb.rot)[1];
            const bx = cx < el.x ? el.x : el.x + box.w, by = el.y + box.h / 2;
            out.push(`<path d="M${bx},${by} L${cx},${cy}" class="trip"/>`);
        }
        out.push(`<rect x="${el.x}" y="${el.y}" width="${box.w}" height="${box.h}" rx="4" class="rbox${sel ? ' sel' : ''}"/>`);
        out.push(textBlock(el.x + 6, el.y + 13, box.lines));
        out.push('</g>');
    });
    // Unconnected terminals
    if (res && res.topo) res.topo.openTerms.forEach(p => out.push(`<circle cx="${p[0]}" cy="${p[1]}" r="3.5" class="open"/>`));
    // Wire end handles
    if (ui) net.wires.forEach(w => { if (ui.selWires.has(w.id)) [w.a, w.b].forEach((p, i) => out.push(`<rect x="${p[0] - 5}" y="${p[1] - 5}" width="10" height="10" class="handle" data-h="wire:${w.id}:${i}"/>`)); });
    return out.join('');
}

function networkBBox(net) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const grow = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    net.els.forEach(e => {
        if (e.type === 'bus') { busEnds(e).forEach(p => grow(...p)); grow(e.x - 160, e.y - 30); grow(e.x, e.y + 56); }
        else if (e.type === 'relay') { const b = relayBox(e); grow(e.x, e.y); grow(e.x + b.w, e.y + b.h); }
        else { grow(e.x - 40, e.y - 50); grow(e.x + 200, e.y + 50); }
    });
    net.wires.forEach(w => { grow(...w.a); grow(...w.b); });
    if (!isFinite(x0)) return { x: 0, y: 0, w: 800, h: 500 };
    return { x: x0 - 20, y: y0 - 20, w: x1 - x0 + 40, h: y1 - y0 + 40 };
}

const SLD_PRINT_STYLE = `.k{stroke:#222;stroke-width:1.6;fill:none}.k.thin{stroke-width:1}.k.dash{stroke-dasharray:3,2}.f{fill:#222;stroke:#222;stroke-width:1.6}.bgf{fill:#fff}
.bus{stroke:#222;stroke-width:5;stroke-linecap:square}.wire{stroke-linejoin:round}.t{font:11px Arial,Helvetica,sans-serif;fill:#222}.tb{font-weight:bold}
.tp{fill:#1565c0}.flt{fill:#c62828}.t.flt{fill:#c62828}.ct{stroke:#1565c0;stroke-width:1.4;fill:none}.trip{stroke:#1565c0;stroke-width:1;stroke-dasharray:4,3;fill:none}
.rbox{fill:#e3f2fd;stroke:#1565c0;stroke-width:1.2}.open{fill:none;stroke:none}.hit,.handle,.selbox{display:none}`;

// Stand-alone SVG for export / PDF (always light, print colours)
function networkSvgString(psld) {
    const net = project.network, res = netAnalysis(), bb = networkBBox(net);
    const body = networkSvgBody(net, { psld, res, showFaults: net.settings.showFaults });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(bb.w)}" height="${Math.round(bb.h)}" viewBox="${bb.x} ${bb.y} ${bb.w} ${bb.h}"><style>${SLD_PRINT_STYLE}</style><rect x="${bb.x}" y="${bb.y}" width="${bb.w}" height="${bb.h}" fill="#fff"/>${body}</svg>`;
}

function svgToPng(svg, scale) {
    return new Promise((resolve, reject) => {
        const m = /width="(\d+)" height="(\d+)"/.exec(svg); const w = +m[1], h = +m[2];
        const img = new Image();
        img.onload = () => {
            const c = document.createElement('canvas'); c.width = Math.round(w * scale); c.height = Math.round(h * scale);
            const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
            resolve({ url: c.toDataURL('image/png'), w, h });
        };
        img.onerror = () => reject(new Error('SVG render failed'));
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
}

/* ---------------------------------------------------------------
   Editor UI
--------------------------------------------------------------- */
const sldUI = {
    mode: 'select', placeType: null, sel: new Set(), selWires: new Set(), drag: null, wireStart: null, cursor: null,
    view: { tx: 220, ty: 60, k: 1 }, pointers: new Map(), pinch: null, active: false, faultNode: null, mounted: false
};
const SLD_COLLAPSE_KEY = 'tccPlotter.sldCollapsed';

function networkSectionHtml() {
    const pal = NET_PALETTE.map(t => `<button class="net-tool" data-place="${t}" title="Add ${NET_TYPES[t].label}"><span class="net-ico">${paletteIcon(t)}</span><span>${NET_TYPES[t].label.replace(' (MCCB / ACB)', '').replace(' / utility', '').replace(' / isolator', '').replace(' / line', '')}</span></button>`).join('');
    return `
    <div class="section-card net-card" id="netCard">
        <div class="net-head">
            <h3 class="section-title" style="margin:0; border:none; padding:0;">Network: SLD / PSLD &amp; Short-Circuit Study <button class="section-help" data-help="help-sld" title="Help on the SLD and short-circuit study"><i class="fa-regular fa-circle-question"></i></button></h3>
            <div class="net-head-actions">
                <label style="font-size:13px; cursor:pointer;" title="Add the drawing and the fault level table to the front of the PDF report"><input type="checkbox" id="netInclude"> Include in PDF</label>
                <button class="btn btn-secondary" id="netCollapseBtn" title="Show / hide the network section"><i class="fa-solid fa-chevron-up"></i></button>
            </div>
        </div>
        <div class="net-body" id="netBody">
            <div class="net-toolbar" role="toolbar" aria-label="SLD tools">
                <div class="net-group">
                    <button class="net-tool" data-mode="select" title="Select and move (V)"><span class="net-ico"><i class="fa-solid fa-arrow-pointer"></i></span><span>Select</span></button>
                    <button class="net-tool" data-mode="wire" title="Draw connections (W). Click a start point, then an end point."><span class="net-ico"><i class="fa-solid fa-pen"></i></span><span>Wire</span></button>
                </div>
                <div class="net-group net-palette">${pal}</div>
                <div class="net-group">
                    <button class="net-tool" data-act="rotate" title="Rotate selection 90° (R)"><span class="net-ico"><i class="fa-solid fa-rotate-right"></i></span><span>Rotate</span></button>
                    <button class="net-tool" data-act="dup" title="Duplicate selection (Ctrl+D)"><span class="net-ico"><i class="fa-solid fa-clone"></i></span><span>Copy</span></button>
                    <button class="net-tool" data-act="del" title="Delete selection (Del)"><span class="net-ico" style="color:#ff4d4d"><i class="fa-solid fa-trash"></i></span><span>Delete</span></button>
                </div>
                <div class="net-group">
                    <button class="net-tool" data-act="zoomOut" title="Zoom out (Ctrl + scroll or pinch)"><span class="net-ico"><i class="fa-solid fa-magnifying-glass-minus"></i></span></button>
                    <button class="net-tool" data-act="zoomIn" title="Zoom in"><span class="net-ico"><i class="fa-solid fa-magnifying-glass-plus"></i></span></button>
                    <button class="net-tool" data-act="fit" title="Fit drawing"><span class="net-ico"><i class="fa-solid fa-expand"></i></span><span>Fit</span></button>
                    <button class="net-tool" data-act="view" id="netViewBtn" title="Switch between SLD (power circuit only) and PSLD (with relays, CTs and settings)"><span class="net-ico"><i class="fa-solid fa-layer-group"></i></span><span id="netViewLbl">PSLD</span></button>
                    <button class="net-tool" data-act="faults" id="netFaultBtn" title="Show fault levels on the busbars"><span class="net-ico"><i class="fa-solid fa-bolt-lightning"></i></span><span>Fault levels</span></button>
                    <button class="net-tool" data-act="svg" title="Download the drawing as SVG"><span class="net-ico"><i class="fa-solid fa-file-code"></i></span><span>SVG</span></button>
                    <button class="net-tool" data-act="png" title="Download the drawing as PNG"><span class="net-ico"><i class="fa-regular fa-image"></i></span><span>PNG</span></button>
                </div>
            </div>
            <div class="net-main">
                <div class="net-canvas-wrap" id="netWrap">
                    <svg id="netSvg" tabindex="0" aria-label="Single line diagram editor">
                        <defs><pattern id="netGridPat" width="${SLD_GRID}" height="${SLD_GRID}" patternUnits="userSpaceOnUse"><circle cx="0" cy="0" r="0.9" class="gdot"/></pattern></defs>
                        <g id="netRoot"></g>
                    </svg>
                    <div class="net-hint" id="netHint"></div>
                    <button class="net-example" id="netExampleBtn" hidden><i class="fa-solid fa-diagram-project"></i> Start with an example 33/11 kV substation</button>
                </div>
                <aside class="net-panel" id="netPanel"></aside>
            </div>
            <div class="net-study">
                <div class="net-study-head">
                    <h4 class="section-subtitle" style="margin:0;">Short-circuit study (IEC 60909-0 method)</h4>
                    <div class="net-study-actions">
                        <button class="btn btn-success" id="netUpdateBtn" title="Fill the linked TCC tabs from the SLD and the study"><i class="fa-solid fa-arrows-rotate"></i> Update TCC tabs from SLD</button>
                    </div>
                </div>
                <div class="net-settings">
                    <div class="form-group"><label>S base (MVA)</label><input type="number" step="any" data-set="sBase"></div>
                    <div class="form-group" title="Voltage factor c for maximum faults above 1 kV (IEC 60909 Table 1: 1.10)"><label>c max &gt; 1 kV</label><input type="number" step="0.01" data-set="cMaxMv"></div>
                    <div class="form-group" title="Voltage factor c for minimum faults above 1 kV (IEC 60909: 1.00)"><label>c min &gt; 1 kV</label><input type="number" step="0.01" data-set="cMinMv"></div>
                    <div class="form-group" title="LV maximum: 1.05 for +6 % tolerance systems, 1.10 for +10 %"><label>c max LV</label><input type="number" step="0.01" data-set="cMaxLv"></div>
                    <div class="form-group" title="LV minimum: 0.95 (+6 % systems) or 0.90 (+10 %)"><label>c min LV</label><input type="number" step="0.01" data-set="cMinLv"></div>
                    <label class="dev-check" title="IEC 60909 impedance correction factor KT for network transformers"><input type="checkbox" data-set="kt"> Apply transformer KT</label>
                </div>
                <div class="net-settings net-upd">
                    <span style="font-size:13px;">Update TCC tabs fills:</span>
                    <label class="dev-check"><input type="checkbox" data-set="updVolt"> Voltages &amp; names</label>
                    <label class="dev-check"><input type="checkbox" data-set="updUp"> Upstream links &amp; Dyn</label>
                    <label class="dev-check"><input type="checkbox" data-set="updFaults"> Fault lines</label>
                    <label class="dev-check"><input type="checkbox" data-set="updDamage"> Damage curves</label>
                    <label class="dev-check" title="New relays, LV breakers and fuses placed on the SLD are added to the TCC tab that is open"><input type="checkbox" data-set="autoAdd"> Add new protection to the open tab</label>
                </div>
                <div id="netWarnings" class="net-warnings" hidden></div>
                <div style="overflow-x:auto;"><table class="fault-table net-table" id="netResults"></table></div>
                <div id="netDevResults"></div>
            </div>
        </div>
    </div>`;
}

function paletteIcon(t) {
    const el = { type: t, rot: 0, p: Object.assign({}, NET_TYPES[t].defaults) };
    if (t === 'bus') return '<svg viewBox="-20 -20 40 40" width="22" height="22"><line x1="-16" y1="0" x2="16" y2="0" class="bus"/></svg>';
    if (t === 'relay') return '<svg viewBox="-20 -20 40 40" width="22" height="22"><rect x="-15" y="-10" width="30" height="20" rx="3" class="rbox"/><text x="0" y="5" text-anchor="middle" class="t tp" style="font-size:12px">R</text></svg>';
    const [y0, y1] = TYPE_EXTENT[t]; const h = Math.max(-y0, y1) + 2;
    return `<svg viewBox="${-h} ${-h} ${2 * h} ${2 * h}" width="22" height="22">${symbolSvg(el, false)}</svg>`;
}

function mountNetwork() {
    const host = document.getElementById('networkSection'); if (!host) return;
    host.innerHTML = networkSectionHtml();
    sldUI.mounted = true;
    const svg = document.getElementById('netSvg');
    svg.addEventListener('pointerdown', onNetPointerDown);
    svg.addEventListener('pointermove', onNetPointerMove);
    svg.addEventListener('pointerup', onNetPointerUp);
    svg.addEventListener('pointercancel', onNetPointerUp);
    svg.addEventListener('wheel', onNetWheel, { passive: false });
    svg.addEventListener('dblclick', () => { if (sldUI.mode === 'wire') { sldUI.wireStart = null; renderNetCanvas(); } });
    svg.addEventListener('contextmenu', e => { if (sldUI.mode !== 'select' || sldUI.wireStart) { e.preventDefault(); setNetMode('select'); } });
    document.addEventListener('pointerdown', e => { sldUI.active = !!e.target.closest('#netWrap'); }, true);
    document.addEventListener('keydown', onNetKey);
    const card = document.getElementById('netCard');
    card.querySelectorAll('[data-help]').forEach(b => b.onclick = () => openHelp(b.dataset.help));
    card.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setNetMode(b.dataset.mode));
    card.querySelectorAll('[data-place]').forEach(b => b.onclick = () => setNetMode('place', b.dataset.place));
    card.querySelectorAll('.net-toolbar [data-act]').forEach(b => b.onclick = () => netAction(b.dataset.act));
    document.getElementById('netCollapseBtn').onclick = () => setNetCollapsed(!document.getElementById('netCard').classList.contains('collapsed'));
    document.getElementById('netUpdateBtn').onclick = updateTabsFromSld;
    document.getElementById('netExampleBtn').onclick = loadExampleNetwork;
    document.getElementById('netInclude').onchange = e => { project.network.settings.include = e.target.checked; commit(); };
    card.querySelectorAll('[data-set]').forEach(inp => inp.addEventListener('change', () => {
        const k = inp.dataset.set; project.network.settings[k] = inp.type === 'checkbox' ? inp.checked : inp.value;
        commit();
    }));
    const panel = document.getElementById('netPanel');
    panel.addEventListener('change', onPanelChange);
    panel.addEventListener('input', e => { if (e.target.dataset.lk !== undefined && e.target.tagName === 'TEXTAREA') { const o = panelLinkObj(e.target); if (o) { o[e.target.dataset.key] = e.target.value; scheduleAutosave(); } } });
    panel.addEventListener('click', onPanelClick);
    document.getElementById('netResults').addEventListener('click', e => {
        const tr = e.target.closest('tr[data-node]'); if (!tr) return;
        sldUI.faultNode = +tr.dataset.node; renderNetResults();
    });
    let collapsed = false; try { collapsed = localStorage.getItem(SLD_COLLAPSE_KEY) === '1'; } catch (e) {}
    setNetCollapsed(collapsed, true);
    new ResizeObserver(() => renderNetCanvas()).observe(document.getElementById('netWrap'));
}

function setNetCollapsed(c, silent) {
    const card = document.getElementById('netCard'); if (!card) return;
    card.classList.toggle('collapsed', c);
    document.querySelector('#netCollapseBtn i').className = c ? 'fa-solid fa-chevron-down' : 'fa-solid fa-chevron-up';
    if (!silent) try { localStorage.setItem(SLD_COLLAPSE_KEY, c ? '1' : '0'); } catch (e) {}
    if (!c) setTimeout(renderNetCanvas, 0);
}

// Called from renderAll (new project, import, undo / redo)
function renderNetwork() {
    if (!sldUI.mounted) mountNetwork();
    if (!project.network) project.network = emptyNetwork();
    netRes = null; resetLinkSigs();
    const ids = new Set(project.network.els.map(e => e.id)), wids = new Set(project.network.wires.map(w => w.id));
    sldUI.sel.forEach(id => { if (!ids.has(id)) sldUI.sel.delete(id); });
    sldUI.selWires.forEach(id => { if (!wids.has(id)) sldUI.selWires.delete(id); });
    const s = project.network.settings;
    document.getElementById('netInclude').checked = !!s.include;
    document.querySelectorAll('#netCard [data-set]').forEach(inp => { const v = s[inp.dataset.set]; if (inp.type === 'checkbox') inp.checked = !!v; else inp.value = v; });
    if (!renderNetwork._fitted && project.network.els.length) { renderNetwork._fitted = true; setTimeout(() => netAction('fit'), 0); }
    renderNetCanvas(); renderNetPanel(); renderNetResults();
}

function setNetMode(mode, type) {
    sldUI.mode = mode; sldUI.placeType = type || null; sldUI.wireStart = null;
    document.querySelectorAll('#netCard [data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
    document.querySelectorAll('#netCard [data-place]').forEach(b => b.classList.toggle('on', mode === 'place' && b.dataset.place === type));
    renderNetCanvas();
}

function netHint() {
    if (sldUI.mode === 'place') return `Click on the drawing to place a ${NET_TYPES[sldUI.placeType].label.toLowerCase()}. Esc to stop.` + (sldUI.placeType === 'relay' ? ' Place it next to a circuit breaker to connect its CT.' : '');
    if (sldUI.mode === 'wire') return sldUI.wireStart ? 'Click the end point (a terminal, a busbar or empty space). Double-click or Esc to finish.' : 'Click a terminal or busbar to start a wire.';
    if (!project.network.els.length) return 'Pick a symbol from the toolbar, then click on the drawing to place it. Stack symbols so their ends touch, or join them with Wire.';
    return 'Drag to move · drag empty space to pan · Shift-drag to box-select · drag from a terminal end to draw a wire · R rotate · Del delete';
}

function renderNetCanvas() {
    if (!sldUI.mounted || !project || !project.network) return;
    const net = project.network, res = netAnalysis(), v = sldUI.view;
    const root = document.getElementById('netRoot'); if (!root) return;
    const psld = net.settings.view === 'psld';
    let html = `<rect x="-100000" y="-100000" width="200000" height="200000" fill="url(#netGridPat)" class="bg"/>`;
    html += networkSvgBody(net, { psld, res, ui: sldUI, showFaults: net.settings.showFaults });
    // Ghosts
    const c = sldUI.cursor;
    if (sldUI.mode === 'place' && c) {
        const t = sldUI.placeType;
        if (t === 'bus') html += `<line x1="${c[0]}" y1="${c[1]}" x2="${c[0] + 200}" y2="${c[1]}" class="bus ghost"/>`;
        else if (t === 'relay') html += `<rect x="${c[0]}" y="${c[1]}" width="70" height="34" rx="4" class="rbox ghost"/>`;
        else html += `<g class="ghost" transform="translate(${c[0]},${c[1]})">${symbolSvg({ type: t, rot: 0, p: NET_TYPES[t].defaults }, psld)}</g>`;
    }
    if (sldUI.mode === 'wire' && sldUI.wireStart && c) {
        html += `<path d="M${wireRoute({ a: sldUI.wireStart, b: c }).map(p => p.join(',')).join(' L')}" class="k wire ghost"/>`;
    }
    if (sldUI.drag && sldUI.drag.kind === 'newwire' && sldUI.drag.end) html += `<path d="M${wireRoute({ a: sldUI.drag.start, b: sldUI.drag.end }).map(p => p.join(',')).join(' L')}" class="k wire ghost"/>`;
    if ((sldUI.mode === 'wire' || (sldUI.drag && sldUI.drag.kind === 'newwire')) && c) html += `<circle cx="${c[0]}" cy="${c[1]}" r="5" class="snap"/>`;
    if (sldUI.drag && sldUI.drag.kind === 'box' && sldUI.drag.end) {
        const [a, b] = [sldUI.drag.start, sldUI.drag.end];
        html += `<rect x="${Math.min(a[0], b[0])}" y="${Math.min(a[1], b[1])}" width="${Math.abs(a[0] - b[0])}" height="${Math.abs(a[1] - b[1])}" class="boxsel"/>`;
    }
    root.innerHTML = html;
    root.setAttribute('transform', `translate(${v.tx},${v.ty}) scale(${v.k})`);
    const svg = document.getElementById('netSvg');
    svg.classList.toggle('m-place', sldUI.mode === 'place'); svg.classList.toggle('m-wire', sldUI.mode === 'wire');
    svg.classList.toggle('view-sld', !psld);
    document.getElementById('netHint').textContent = netHint();
    document.getElementById('netViewLbl').textContent = psld ? 'PSLD' : 'SLD';
    document.getElementById('netFaultBtn').classList.toggle('on', !!net.settings.showFaults);
    document.getElementById('netExampleBtn').hidden = net.els.length > 0;
    document.querySelectorAll('#netCard [data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === sldUI.mode));
}

/* ----- pointer handling ----- */
function netWorld(e) {
    const r = document.getElementById('netSvg').getBoundingClientRect(), v = sldUI.view;
    return [(e.clientX - r.left - v.tx) / v.k, (e.clientY - r.top - v.ty) / v.k];
}
const snapPt = p => [snapG(p[0]), snapG(p[1])];

// Snap for wire ends: nearest terminal / wire end, else a point on a busbar, else the grid
function snapWirePoint(p) {
    const net = project.network, tol = 14 / sldUI.view.k;
    let best = null, bd = tol;
    const cand = q => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; best = q; } };
    net.els.forEach(el => elTerms(el).forEach(cand));
    net.wires.forEach(w => { cand(w.a); cand(w.b); });
    if (best) return { pt: best.slice(), hit: true };
    for (const b of net.els.filter(e => e.type === 'bus')) {
        const [a, c] = busEnds(b);
        if (a[1] === c[1] && Math.abs(p[1] - a[1]) < tol && p[0] >= a[0] - tol && p[0] <= c[0] + tol) return { pt: [Math.min(c[0], Math.max(a[0], snapG(p[0]))), a[1]], hit: true };
        if (a[0] === c[0] && Math.abs(p[0] - a[0]) < tol && p[1] >= a[1] - tol && p[1] <= c[1] + tol) return { pt: [a[0], Math.min(c[1], Math.max(a[1], snapG(p[1])))], hit: true };
    }
    for (const w of net.wires) { const r = wireRoute(w), g = snapPt(p); for (let i = 0; i < r.length - 1; i++) if (onSeg(g, r[i], r[i + 1])) return { pt: g, hit: true }; }
    return { pt: snapPt(p), hit: false };
}

function onNetPointerDown(e) {
    const svg = document.getElementById('netSvg');
    svg.setPointerCapture(e.pointerId);
    svg.focus({ preventScroll: true });
    sldUI.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (sldUI.pointers.size === 2) {
        const [p1, p2] = [...sldUI.pointers.values()];
        sldUI.pinch = { d: Math.hypot(p1[0] - p2[0], p1[1] - p2[1]), k: sldUI.view.k, tx: sldUI.view.tx, ty: sldUI.view.ty, cx: (p1[0] + p2[0]) / 2, cy: (p1[1] + p2[1]) / 2 };
        sldUI.drag = null; return;
    }
    const w = netWorld(e), t = e.target;
    const base = { x0: e.clientX, y0: e.clientY, start: w, moved: false };
    if (sldUI.mode !== 'select') { sldUI.drag = Object.assign(base, { kind: 'click', tx: sldUI.view.tx, ty: sldUI.view.ty }); return; }
    const h = t.closest('[data-h]');
    if (h) { const [kind, id, i] = h.dataset.h.split(':'); sldUI.drag = Object.assign(base, { kind: 'handle', hk: kind, id, i: +i }); return; }
    const net = project.network;
    // Start a wire from a terminal end
    const near = snapWirePoint(w);
    if (near.hit && Math.hypot(near.pt[0] - w[0], near.pt[1] - w[1]) < 7 / sldUI.view.k && !t.closest('.relay')) {
        const onEl = net.els.some(el => elTerms(el).some(q => q[0] === near.pt[0] && q[1] === near.pt[1])) || net.wires.some(wr => [wr.a, wr.b].some(q => q[0] === near.pt[0] && q[1] === near.pt[1]));
        if (onEl) { sldUI.drag = Object.assign(base, { kind: 'newwire', start: near.pt }); return; }
    }
    const g = t.closest('[data-id]'), wire = t.closest('[data-wire]');
    if (g || wire) {
        const id = g ? g.dataset.id : null, wid = wire ? wire.dataset.wire : null;
        const isSel = id ? sldUI.sel.has(id) : sldUI.selWires.has(wid);
        if (e.shiftKey) { const s = id ? sldUI.sel : sldUI.selWires, k = id || wid; if (s.has(k)) s.delete(k); else s.add(k); }
        else if (!isSel) { sldUI.sel.clear(); sldUI.selWires.clear(); (id ? sldUI.sel : sldUI.selWires).add(id || wid); }
        sldUI.drag = Object.assign(base, { kind: 'move', orig: captureMove() });
        renderNetCanvas(); renderNetPanel();
        return;
    }
    sldUI.drag = Object.assign(base, { kind: e.shiftKey ? 'box' : 'pan', tx: sldUI.view.tx, ty: sldUI.view.ty });
}

// Snapshot of what moves with the selection: elements, and wire ends attached to them
function captureMove() {
    const net = project.network, els = net.els.filter(e => sldUI.sel.has(e.id));
    const pts = []; els.forEach(el => elTerms(el).forEach(p => pts.push(p)));
    const buses = els.filter(e => e.type === 'bus');
    const wires = net.wires.map(w => {
        const whole = sldUI.selWires.has(w.id);
        const moves = [w.a, w.b].map(p => whole || pts.some(q => q[0] === p[0] && q[1] === p[1]) || buses.some(b => { const [a, c] = busEnds(b); return onSeg(p, a, c); }));
        return moves[0] || moves[1] ? { w, a: w.a.slice(), b: w.b.slice(), moves } : null;
    }).filter(Boolean);
    return { els: els.map(el => ({ el, x: el.x, y: el.y })), wires };
}

function onNetPointerMove(e) {
    if (sldUI.pointers.has(e.pointerId)) sldUI.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (sldUI.pinch && sldUI.pointers.size === 2) {
        const [p1, p2] = [...sldUI.pointers.values()], pi = sldUI.pinch;
        const d = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]), k = Math.min(4, Math.max(0.15, pi.k * d / pi.d));
        const r = document.getElementById('netSvg').getBoundingClientRect(), cx = pi.cx - r.left, cy = pi.cy - r.top;
        const mx = (p1[0] + p2[0]) / 2 - pi.cx, my = (p1[1] + p2[1]) / 2 - pi.cy;
        sldUI.view = { k, tx: cx - (cx - pi.tx) * k / pi.k + mx, ty: cy - (cy - pi.ty) * k / pi.k + my };
        renderNetCanvas(); return;
    }
    const w = netWorld(e), d = sldUI.drag;
    if (d && !d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 4) d.moved = true;
    if (sldUI.mode === 'wire' || (d && d.kind === 'newwire')) sldUI.cursor = snapWirePoint(w).pt;
    else if (sldUI.mode === 'place') sldUI.cursor = snapPt(w);
    if (!d || !d.moved) { if (sldUI.mode !== 'select' || (d && d.kind === 'newwire')) renderNetCanvas(); return; }
    if (d.kind === 'pan' || d.kind === 'click') { sldUI.view.tx = d.tx + e.clientX - d.x0; sldUI.view.ty = d.ty + e.clientY - d.y0; } else if (d.kind === 'move') {
        const dx = snapG(w[0] - d.start[0]), dy = snapG(w[1] - d.start[1]);
        d.orig.els.forEach(o => { o.el.x = o.x + dx; o.el.y = o.y + dy; });
        d.orig.wires.forEach(o => { o.w.a = o.moves[0] ? [o.a[0] + dx, o.a[1] + dy] : o.a.slice(); o.w.b = o.moves[1] ? [o.b[0] + dx, o.b[1] + dy] : o.b.slice(); });
        netRes = null;
    } else if (d.kind === 'handle') {
        if (d.hk === 'bus') {
            const b = netEl(d.id); if (!b) return;
            if (!d.ob) d.ob = { x: b.x, y: b.y, w: b.w };
            const vert = b.rot === 90 || b.rot === 270, p = snapPt(w);
            if (d.i === 0) { if (vert) { const end = d.ob.y + d.ob.w; b.y = Math.min(p[1], end - 40); b.w = end - b.y; } else { const end = d.ob.x + d.ob.w; b.x = Math.min(p[0], end - 40); b.w = end - b.x; } }
            else b.w = Math.max(40, vert ? p[1] - d.ob.y : p[0] - d.ob.x);
        } else {
            const wr = project.network.wires.find(x => x.id === d.id); if (!wr) return;
            wr[d.i ? 'b' : 'a'] = snapWirePoint(w).pt;
        }
        netRes = null;
    } else if (d.kind === 'newwire') d.end = sldUI.cursor;
    else if (d.kind === 'box') d.end = w;
    renderNetCanvas();
}

function onNetPointerUp(e) {
    sldUI.pointers.delete(e.pointerId);
    if (sldUI.pinch) { if (sldUI.pointers.size < 2) sldUI.pinch = null; sldUI.drag = null; return; }
    const d = sldUI.drag; sldUI.drag = null; if (!d) return;
    const w = netWorld(e), net = project.network;
    if (d.kind === 'click' && !d.moved) {
        if (sldUI.mode === 'place') placeElement(sldUI.placeType, snapPt(w));
        else if (sldUI.mode === 'wire') {
            const s = snapWirePoint(w);
            if (!sldUI.wireStart) sldUI.wireStart = s.pt;
            else if (s.pt[0] !== sldUI.wireStart[0] || s.pt[1] !== sldUI.wireStart[1]) {
                net.wires.push({ id: uid('wir'), a: sldUI.wireStart, b: s.pt });
                sldUI.wireStart = s.hit ? null : s.pt;
                commit();
            }
            renderNetCanvas();
        }
        return;
    }
    if (d.kind === 'move' || d.kind === 'handle') { if (d.moved) commit(); else renderNetCanvas(); return; }
    if (d.kind === 'newwire') {
        if (d.moved && d.end && (d.end[0] !== d.start[0] || d.end[1] !== d.start[1])) { net.wires.push({ id: uid('wir'), a: d.start, b: d.end }); commit(); }
        else renderNetCanvas();
        return;
    }
    if (d.kind === 'box' && d.end) {
        const x0 = Math.min(d.start[0], d.end[0]), x1 = Math.max(d.start[0], d.end[0]), y0 = Math.min(d.start[1], d.end[1]), y1 = Math.max(d.start[1], d.end[1]);
        const inside = p => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
        net.els.forEach(el => { if (inside([el.x, el.y])) sldUI.sel.add(el.id); });
        net.wires.forEach(wr => { if (inside(wr.a) && inside(wr.b)) sldUI.selWires.add(wr.id); });
        renderNetCanvas(); renderNetPanel(); return;
    }
    if ((d.kind === 'pan' || d.kind === 'box') && !d.moved) { sldUI.sel.clear(); sldUI.selWires.clear(); renderNetCanvas(); renderNetPanel(); }
}

function onNetWheel(e) {
    if (!(e.ctrlKey || e.metaKey) && !sldUI.active) return;   // plain scrolling moves the page until the drawing is clicked
    e.preventDefault();
    const r = document.getElementById('netSvg').getBoundingClientRect();
    zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
}
function zoomAt(cx, cy, f) {
    const v = sldUI.view, k = Math.min(4, Math.max(0.15, v.k * f));
    sldUI.view = { k, tx: cx - (cx - v.tx) * k / v.k, ty: cy - (cy - v.ty) * k / v.k };
    renderNetCanvas();
}

function onNetKey(e) {
    if (!sldUI.active || !sldUI.mounted) return;
    const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') { if (sldUI.mode !== 'select') setNetMode('select'); else { sldUI.sel.clear(); sldUI.selWires.clear(); renderNetCanvas(); renderNetPanel(); } }
    else if (k === 'delete' || k === 'backspace') { e.preventDefault(); netAction('del'); }
    else if (k === 'r' && !e.ctrlKey && !e.metaKey) netAction('rotate');
    else if (k === 'w' && !e.ctrlKey && !e.metaKey) setNetMode('wire');
    else if (k === 'v' && !e.ctrlKey && !e.metaKey) setNetMode('select');
    else if (k === 'd' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); netAction('dup'); }
}

function nextName(type) {
    const base = NET_TYPES[type].defaults.name.replace(/\d+$/, '');
    const used = new Set(project.network.els.map(e => e.p.name));
    if (!/\d$/.test(NET_TYPES[type].defaults.name)) { if (!used.has(base)) return base; }
    for (let i = 1; ; i++) if (!used.has(base + i)) return base + i;
}

function placeElement(type, pt) {
    const net = project.network, t = NET_TYPES[type];
    const el = { id: uid('nel'), type, x: pt[0], y: pt[1], rot: 0, p: Object.assign({}, t.defaults) };
    el.p.name = nextName(type);
    if (type === 'bus') { el.w = 200; }
    if (t.linkKind) el.links = [];
    if (type === 'relay') {
        // Attach to the nearest breaker
        let best = null, bd = 160;
        net.els.filter(e => e.type === 'cb' || e.type === 'lvcb').forEach(cb => { const d = Math.hypot(cb.x - pt[0], cb.y - pt[1]); if (d < bd && !net.els.some(r => r.type === 'relay' && r.p.cb === cb.id)) { bd = d; best = cb; } });
        if (best) el.p.cb = best.id;
    }
    net.els.push(el);
    sldUI.sel = new Set([el.id]); sldUI.selWires.clear();
    netRes = null;
    if (t.linkKind && net.settings.autoAdd && project.activeTabId && (type !== 'relay' || el.p.cb)) {
        addNetLink(el, project.activeTabId, 'Phase');   // commits
    } else commit();
    setNetMode('select');
    renderNetPanel();
}

function netAction(act) {
    const net = project.network;
    if (act === 'zoomIn' || act === 'zoomOut') { const r = document.getElementById('netSvg').getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, act === 'zoomIn' ? 1.25 : 0.8); return; }
    if (act === 'fit') {
        const r = document.getElementById('netSvg').getBoundingClientRect(); if (!r.width) return;
        const bb = networkBBox(net), k = Math.min(2, Math.max(0.15, Math.min(r.width / bb.w, r.height / bb.h) * 0.95));
        sldUI.view = { k, tx: (r.width - bb.w * k) / 2 - bb.x * k, ty: (r.height - bb.h * k) / 2 - bb.y * k };
        renderNetCanvas(); return;
    }
    if (act === 'view') { net.settings.view = net.settings.view === 'psld' ? 'sld' : 'psld'; commit(); renderNetCanvas(); return; }
    if (act === 'faults') { net.settings.showFaults = !net.settings.showFaults; commit(); renderNetCanvas(); return; }
    if (act === 'svg') { saveFile(new Blob([networkSvgString(net.settings.view === 'psld')], { type: 'image/svg+xml' }), `${net.settings.view.toUpperCase()}_${fileBaseName()}.svg`); return; }
    if (act === 'png') {
        svgToPng(networkSvgString(net.settings.view === 'psld'), 2).then(r => fetch(r.url)).then(x => x.blob()).then(b => saveFile(b, `${net.settings.view.toUpperCase()}_${fileBaseName()}.png`)).catch(err => showToast('Could not make the PNG: ' + escHtml(err.message)));
        return;
    }
    const els = net.els.filter(e => sldUI.sel.has(e.id));
    if (act === 'rotate') {
        if (!els.length) return;
        els.forEach(el => {
            if (el.type === 'relay') return;
            const before = elTerms(el);
            el.rot = (el.rot + 90) % 360;
            if (el.type === 'bus') { el.rot = el.rot % 180; return; }
            const after = elTerms(el);
            net.wires.forEach(w => ['a', 'b'].forEach(k => { const i = before.findIndex(q => q[0] === w[k][0] && q[1] === w[k][1]); if (i >= 0) w[k] = after[i].slice(); }));
        });
        commit(); return;
    }
    if (act === 'dup') {
        if (!els.length) return;
        const map = {};
        const copies = els.map(el => { const c = JSON.parse(JSON.stringify(el)); c.id = uid('nel'); c.x += 40; c.y += 40; c.p.name = nextName(el.type) ; if (c.links) c.links = []; map[el.id] = c.id; return c; });
        copies.forEach(c => { if (c.type === 'relay' && map[c.p.cb]) c.p.cb = map[c.p.cb]; });
        const wcopies = net.wires.filter(w => sldUI.selWires.has(w.id)).map(w => ({ id: uid('wir'), a: [w.a[0] + 40, w.a[1] + 40], b: [w.b[0] + 40, w.b[1] + 40] }));
        net.els.push(...copies); net.wires.push(...wcopies);
        sldUI.sel = new Set(copies.map(c => c.id)); sldUI.selWires = new Set(wcopies.map(w => w.id));
        commit(); renderNetPanel(); return;
    }
    if (act === 'del') {
        const nEl = els.length, nW = sldUI.selWires.size; if (!nEl && !nW) return;
        const kept = els.reduce((n, e) => n + ((e.links || []).length), 0);
        const ids = new Set(els.map(e => e.id));
        net.els = net.els.filter(e => !ids.has(e.id));
        net.els.forEach(e => { if (e.type === 'relay' && ids.has(e.p.cb)) e.p.cb = ''; });
        net.wires = net.wires.filter(w => !sldUI.selWires.has(w.id));
        sldUI.sel.clear(); sldUI.selWires.clear();
        commit(); renderNetPanel();
        showToast(`Deleted ${nEl + nW} item${nEl + nW > 1 ? 's' : ''} from the SLD.${kept ? ' Their relays and devices on the TCC tabs were kept.' : ''}`, [{ label: 'Undo', onClick: undo }]);
    }
}

/* ----- properties panel ----- */
const RELAY_PANEL_FIELDS = parameters.filter(p => !['actions', 'color', 'upstream'].includes(p.id));

function panelFieldHtml(spec, value, attr) {
    const [k, label, kind] = spec;
    if (kind === 'check') return `<label class="dev-check"><input type="checkbox" ${attr}="${k}" ${value ? 'checked' : ''}> ${label}</label>`;
    if (Array.isArray(kind)) return `<div class="form-group"><label>${label}</label><select ${attr}="${k}">${kind.map(o => `<option ${o === value ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`;
    return `<div class="form-group"><label>${label}</label><input type="${kind === 'num' ? 'number' : 'text'}" ${kind === 'num' ? 'step="any"' : ''} ${attr}="${k}" value="${escHtml(value)}"></div>`;
}

function linkFormHtml(l, i) {
    const o = netLinkObj(l); if (!o) return '';
    const at = `data-lk="${i}" data-key`;
    if (!o.kind) return RELAY_PANEL_FIELDS.map(p => panelFieldHtml([p.id, p.label, p.type === 'select' ? p.options : p.type === 'number' ? 'num' : 'text'], o[p.id], at)).join('');
    if (o.kind === 'fuse') return fuseFields.map(f => panelFieldHtml([f.k, f.label, f.type === 'number' ? 'num' : 'text'], o[f.k], at)).join('')
        + ['mm', 'tc'].map(k => `<div class="form-group"><label>${k === 'mm' ? 'Minimum melt' : 'Total clearing'} points: I (A) t (s)</label><textarea rows="5" ${at}="${k}">${escHtml(o[k])}</textarea></div>`).join('');
    return breakerGroups.map(g => `<fieldset class="dev-group${g.on && !o[g.on] ? ' dev-off' : ''}"><legend>${g.on ? `<input type="checkbox" ${at}="${g.on}" ${o[g.on] ? 'checked' : ''}> ` : ''}${g.title}</legend>${g.fields.map(f => panelFieldHtml([f.k, f.label, f.type === 'check' ? 'check' : f.type === 'select' ? f.options : f.type === 'number' ? 'num' : 'text'], o[f.k], at)).join('')}</fieldset>`).join('');
}

function existingOptions(el, tabId) {
    const tab = getTab(tabId); if (!tab) return '';
    const used = new Set(); project.network.els.forEach(e => (e.links || []).forEach(l => used.add(l.id)));
    const items = el.type === 'relay' ? tab.relays.map((r, i) => ({ id: r.id, name: relayLabel(r, i) }))
        : (tab.devices || []).filter(d => d.kind === NET_TYPES[el.type].linkKind).map(d => ({ id: d.id, name: d.name || '(unnamed)' }));
    return `<option value="">New ${el.type === 'relay' ? 'relay' : el.type === 'fuse' ? 'fuse' : 'breaker'}</option>` + items.filter(x => !used.has(x.id)).map(x => `<option value="${x.id}">Link: ${escHtml(x.name)}</option>`).join('');
}

function renderNetPanel() {
    const panel = document.getElementById('netPanel'); if (!panel || !project) return;
    const net = project.network, sel = net.els.filter(e => sldUI.sel.has(e.id)), nW = sldUI.selWires.size;
    if (!sel.length && !nW) {
        const n = t => net.els.filter(e => e.type === t).length;
        panel.innerHTML = `<h4>Network</h4>
            <p class="net-muted">${net.els.length ? `${n('bus')} busbars, ${n('tx')} transformers, ${n('cable')} cables, ${n('cb') + n('lvcb')} breakers, ${n('fuse')} fuses, ${n('relay')} relays.` : 'Nothing drawn yet.'}</p>
            <p class="net-muted">Select an item to edit it. Relays, LV breakers and fuses can be linked to TCC tabs: their settings are then the same here and on the tab, and <b>Update TCC tabs from SLD</b> fills in voltages, upstream links, fault lines and damage curves.</p>
            <p class="net-muted">A red dot is a terminal that is not connected.</p>`;
        return;
    }
    if (sel.length + nW > 1 || !sel.length) {
        panel.innerHTML = `<h4>${sel.length + nW} item${sel.length + nW > 1 ? 's' : ''} selected</h4>
            <div class="net-panel-btns"><button class="btn btn-secondary" data-act="rotate"><i class="fa-solid fa-rotate-right"></i> Rotate</button>
            <button class="btn btn-secondary" data-act="dup"><i class="fa-solid fa-clone"></i> Duplicate</button>
            <button class="btn btn-danger" data-act="del"><i class="fa-solid fa-trash"></i> Delete</button></div>`;
        return;
    }
    const el = sel[0], t = NET_TYPES[el.type];
    let html = `<h4><span class="net-ico">${paletteIcon(el.type)}</span> ${t.label}</h4><div class="net-fields">`;
    t.fields.forEach(f => {
        if (f[2] === 'cbref') {
            const cbs = net.els.filter(e => e.type === 'cb' || e.type === 'lvcb');
            html += `<div class="form-group"><label>${f[1]}</label><select data-pk="cb"><option value="">- none -</option>${cbs.map(c => `<option value="${c.id}" ${c.id === el.p.cb ? 'selected' : ''}>${escHtml(netElName(c))}</option>`).join('')}</select></div>`;
        } else html += panelFieldHtml(f, el.p[f[0]], 'data-pk');
    });
    if (el.type === 'bus') html += panelFieldHtml(['w', 'Length on drawing (px)', 'num'], el.w, 'data-pk');
    html += '</div>';
    const res = netAnalysis();
    const nodes = res.topo.termNode[el.id] || [];
    const f = nodes.map(n => res.fault && res.fault[n]).find(Boolean);
    if (el.type === 'bus' && f) html += `<div class="net-mini">Ik" ${kA(f.ik3)} kA · ip ${kA(f.ip)} kA · Ik1 ${f.ik1 > 0 ? kA(f.ik1) + ' kA' : 'n/a'} · X/R ${isFinite(f.xr) ? f.xr.toFixed(1) : '-'}</div>`;
    if (t.linkKind) {
        html += `<h5>TCC tabs</h5>`;
        if (el.type === 'relay' && !el.p.cb) html += `<p class="net-muted">Pick the breaker this relay's CT is on, so the study knows where it sits.</p>`;
        (el.links || []).forEach((l, i) => {
            const o = netLinkObj(l), tab = getTab(l.tab); if (!o || !tab) return;
            html += `<details class="net-link" ${i === 0 ? 'open' : ''}><summary><span><b>${escHtml(tab.name)}</b> · ${l.fn === 'Earth' ? 'Earth fault' : 'Phase'}${o.kind ? '' : ' · ' + escHtml(o.devId)}</span>
                <span class="net-link-btns"><button data-act="show" data-li="${i}" title="Show on the tab"><i class="fa-solid fa-table-list"></i></button><button data-act="unlink" data-li="${i}" title="Unlink (keeps it on the tab)"><i class="fa-solid fa-link-slash"></i></button></span></summary>
                <div class="net-fields">${linkFormHtml(l, i)}</div></details>`;
        });
        const tabOpts = project.tabs.map(tb => `<option value="${tb.id}" ${tb.id === project.activeTabId ? 'selected' : ''}>${escHtml(tb.name)}</option>`).join('');
        html += `<div class="net-addlink"><select id="netLinkTab" title="TCC tab">${tabOpts}</select>
            ${el.type === 'relay' ? '<select id="netLinkFn" title="Function"><option value="Phase">Phase</option><option value="Earth">Earth fault</option></select>' : ''}
            <select id="netLinkExisting" title="Make a new one, or link one already on the tab">${existingOptions(el, project.activeTabId)}</select>
            <button class="btn btn-success" data-act="addlink"><i class="fa-solid fa-plus"></i> Add to tab</button></div>`;
    }
    html += `<div class="net-panel-btns"><button class="btn btn-secondary" data-act="rotate"><i class="fa-solid fa-rotate-right"></i></button>
        <button class="btn btn-secondary" data-act="dup"><i class="fa-solid fa-clone"></i></button>
        <button class="btn btn-danger" data-act="del"><i class="fa-solid fa-trash"></i> Delete</button></div>`;
    panel.innerHTML = html;
}

function panelEl() { const ids = [...sldUI.sel]; return ids.length === 1 ? netEl(ids[0]) : null; }
function panelLinkObj(input) { const el = panelEl(); const l = el && el.links && el.links[+input.dataset.lk]; return l ? netLinkObj(l) : null; }

function onPanelChange(e) {
    const inp = e.target, el = panelEl();
    if (inp.id === 'netLinkTab' && el) { document.getElementById('netLinkExisting').innerHTML = existingOptions(el, inp.value); return; }
    if (!el) return;
    const val = inp.type === 'checkbox' ? inp.checked : inp.value;
    if (inp.dataset.pk) {
        const k = inp.dataset.pk;
        if (k === 'w') el.w = Math.max(40, snapG(parseFloat(val) || 200));
        else el.p[k] = val;
        commit(); renderNetCanvas();
        if (inp.type === 'checkbox' || inp.tagName === 'SELECT') renderNetPanel();
        return;
    }
    if (inp.dataset.lk !== undefined) {
        const l = el.links[+inp.dataset.lk], o = l && netLinkObj(l); if (!o) return;
        o[inp.dataset.key] = val;
        refreshTabViews([l.tab]);
        commit(); renderNetCanvas();
        if (inp.dataset.key.endsWith('On') || inp.dataset.key === 'frame') renderNetPanel();
    }
}

function onPanelClick(e) {
    const b = e.target.closest('[data-act]'); if (!b) return;
    e.preventDefault();
    const el = panelEl(), act = b.dataset.act;
    if (['rotate', 'dup', 'del'].includes(act)) return netAction(act);
    if (!el) return;
    if (act === 'addlink') {
        const tabId = document.getElementById('netLinkTab').value, fnSel = document.getElementById('netLinkFn');
        addNetLink(el, tabId, fnSel ? fnSel.value : 'Phase', document.getElementById('netLinkExisting').value || null);
    } else if (act === 'unlink') removeNetLink(el, +b.dataset.li);
    else if (act === 'show') showLinkOnTab(el.links[+b.dataset.li]);
}

function showLinkOnTab(l) {
    if (!l) return;
    switchTab(l.tab);
    setTimeout(() => {
        const target = document.getElementById(`th_relay_${l.id}`) || document.getElementById(`devCard_${l.id}`);
        if (!target) return;
        target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        target.classList.add('net-flash'); setTimeout(() => target.classList.remove('net-flash'), 1600);
    }, 50);
}

// From a relay column or device card: select the SLD element and bring it into view
function showObjOnSld(objId) {
    const el = elementForObj(objId); if (!el) return;
    setNetCollapsed(false);
    sldUI.sel = new Set([el.id]); sldUI.selWires.clear();
    const r = document.getElementById('netSvg').getBoundingClientRect(), k = sldUI.view.k;
    sldUI.view.tx = r.width / 2 - el.x * k; sldUI.view.ty = r.height / 2 - el.y * k;
    renderNetCanvas(); renderNetPanel();
    document.getElementById('netCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ----- study results ----- */
function busRows(res) {
    return project.network.els.filter(e => e.type === 'bus').map(b => ({ b, n: res.topo.busNode[b.id], f: res.fault[res.topo.busNode[b.id]] }))
        .sort((x, y) => (parseFloat(y.b.p.kv) || 0) - (parseFloat(x.b.p.kv) || 0) || (x.b.y - y.b.y));
}

function renderNetResults() {
    const tbl = document.getElementById('netResults'); if (!tbl || !project) return;
    const res = netAnalysis(), warn = document.getElementById('netWarnings');
    const msgs = (res.warnings || []).slice();
    if (res.topo && res.topo.openTerms.length) msgs.push(`${res.topo.openTerms.length} terminal${res.topo.openTerms.length > 1 ? 's are' : ' is'} not connected (red dots).`);
    project.network.els.filter(e => e.type === 'bus' && res.live && !res.live[res.topo.busNode[e.id]]).forEach(b => msgs.push(`${netElName(b)} is not connected to a source.`));
    warn.hidden = !msgs.length || !project.network.els.length;
    warn.innerHTML = `<ul>${[...new Set(msgs)].map(m => `<li>${escHtml(m)}</li>`).join('')}</ul>`;
    const rows = busRows(res);
    if (!rows.length) { tbl.innerHTML = '<tbody><tr><td class="net-muted">Add busbars to see their fault levels.</td></tr></tbody>'; document.getElementById('netDevResults').innerHTML = ''; return; }
    const selBus = [...sldUI.sel].map(netEl).find(e => e && e.type === 'bus');
    if (selBus) sldUI.faultNode = res.topo.busNode[selBus.id];
    tbl.innerHTML = `<thead><tr><th>Busbar</th><th>kV</th><th>Ik" 3ph max (kA)</th><th>ip (kA)</th><th>X/R</th><th>Sk" (MVA)</th><th>Ik" 3ph min (kA)</th><th>Ik" 2ph min (kA)</th><th>Ik1 E/F max (kA)</th><th>Ik1 E/F min (kA)</th></tr></thead><tbody>`
        + rows.map(({ b, n, f }) => `<tr data-node="${n}" class="${n === sldUI.faultNode ? 'on' : ''}"><td>${escHtml(b.p.name)}</td><td>${fmtNum(b.p.kv)}</td>${f
            ? `<td><b>${kA(f.ik3)}</b></td><td>${kA(f.ip)}</td><td>${isFinite(f.xr) ? f.xr.toFixed(1) : '-'}</td><td>${f.sk.toFixed(1)}</td><td>${kA(f.ik3min)}</td><td>${kA(f.ik2min)}</td><td>${f.ik1 > 0 ? kA(f.ik1) : 'n/a'}</td><td>${f.ik1min > 0 ? kA(f.ik1min) : 'n/a'}</td>`
            : '<td colspan="8" class="net-muted">not energised</td>'}</tr>`).join('') + '</tbody>';
    const dev = document.getElementById('netDevResults');
    const fn = sldUI.faultNode, ff = res.fault && res.fault[fn];
    if (!ff) { dev.innerHTML = '<p class="net-muted">Click a busbar row (or select a busbar) to see the current through each breaker and fuse for a fault there.</p>'; return; }
    const bus = rows.find(r => r.n === fn);
    const c3 = deviceCurrents(res, fn, '3PH'), cpp = deviceCurrents(res, fn, 'PP'), cpe = deviceCurrents(res, fn, 'PE');
    const list = project.network.els.filter(e => SWITCH_TYPES.includes(e.type) && c3[e.id] && c3[e.id].I > ff.ik3 * 0.002);
    const a = v => v ? Math.round(v).toLocaleString('en-AU') : '-';
    dev.innerHTML = `<h4 class="section-subtitle" style="margin-top:14px;">Currents through switchgear for a fault at ${escHtml(bus ? bus.b.p.name : '')} (A, at each device's own voltage)</h4>
        <div style="overflow-x:auto;"><table class="fault-table net-table"><thead><tr><th>Device</th><th>kV</th><th>3ph max</th><th>2ph min</th><th>E/F max (phase)</th><th>E/F max (3I0)</th></tr></thead><tbody>`
        + (list.length ? list.map(e => `<tr><td>${escHtml(netElName(e))}</td><td>${fmtNum(res.kv[res.topo.termNode[e.id][0]])}</td><td>${a(c3[e.id].I)}</td><td>${a(cpp[e.id] && cpp[e.id].I)}</td><td>${a(cpe[e.id] && cpe[e.id].I)}</td><td>${a(cpe[e.id] && cpe[e.id].I0x3)}</td></tr>`).join('')
            : '<tr><td colspan="6" class="net-muted">No breaker or fuse carries fault current.</td></tr>') + '</tbody></table></div>';
}

/* ----- PDF report pages ----- */
async function addNetworkPdfPages(doc, logoDataUrl, baseSheet, pageNum, isFirstPage) {
    const net = project && project.network;
    if (!net || !net.settings.include || !net.els.length) return { pageNum, isFirstPage };
    const psld = net.settings.view === 'psld';
    try {
        const img = await svgToPng(networkSvgString(psld), 2);
        if (!isFirstPage) doc.addPage(); isFirstPage = false;
        const maxW = 802, maxH = 470, s = Math.min(maxW / img.w, maxH / img.h, 1.6);
        doc.addImage(img.url, 'PNG', 20 + (maxW - img.w * s) / 2, 20, img.w * s, img.h * s);
        drawAureconPdfFooter(doc, logoDataUrl, psld ? 'Protection Single Line Diagram' : 'Single Line Diagram', `${baseSheet}/${pageNum}`); pageNum++;
    } catch (err) { console.error('SLD image for the PDF failed', err); }
    const res = netAnalysis(), rows = busRows(res).filter(r => r.f);
    if (rows.length) {
        if (!isFirstPage) doc.addPage(); isFirstPage = false;
        const S = net.settings;
        const footed = new Set();
        doc.setFontSize(12); doc.setFont('helvetica', 'bold'); doc.setTextColor(0); doc.text('Short-circuit study (IEC 60909-0 method)', 20, 32);
        doc.setFontSize(8); doc.setFont('helvetica', 'normal');
        doc.text(`c max ${S.cMaxMv} (>1 kV) / ${S.cMaxLv} (LV); c min ${S.cMinMv} / ${S.cMinLv}; S base ${S.sBase} MVA; transformer KT ${S.kt ? 'applied' : 'not applied'}. Pre-fault load currents neglected. ip by method B.`, 20, 44);
        doc.autoTable({
            head: [['Busbar', 'kV', 'Ik" 3ph max (kA)', 'ip (kA)', 'X/R', 'Sk" (MVA)', 'Ik" 3ph min (kA)', 'Ik" 2ph min (kA)', 'Ik1 E/F max (kA)', 'Ik1 E/F min (kA)']],
            body: rows.map(({ b, f }) => [b.p.name, fmtNum(b.p.kv), kA(f.ik3), kA(f.ip), isFinite(f.xr) ? f.xr.toFixed(1) : '-', f.sk.toFixed(1), kA(f.ik3min), kA(f.ik2min), f.ik1 > 0 ? kA(f.ik1) : 'n/a', f.ik1min > 0 ? kA(f.ik1min) : 'n/a']),
            startY: 52, theme: 'striped', headStyles: { fillColor: [44, 53, 37] }, alternateRowStyles: { fillColor: [240, 240, 240] }, margin: { top: 40, bottom: 100 },
            didDrawPage: () => { const pg = doc.getCurrentPageInfo().pageNumber; if (footed.has(pg)) return; footed.add(pg); drawAureconPdfFooter(doc, logoDataUrl, 'Short-Circuit Study', `${baseSheet}/${pageNum}`); pageNum++; }
        });
    }
    return { pageNum, isFirstPage };
}

/* ----- example network (the 33/11 kV worked example in examples/) ----- */
function exampleNetworkData() {
    const E = (type, x, y, p, extra) => Object.assign({ id: uid('nel'), type, x, y, rot: 0, p: Object.assign({}, NET_TYPES[type].defaults, p), links: NET_TYPES[type].linkKind ? [] : undefined }, extra || {});
    const els = [], add = e => { els.push(e); return e; };
    add(E('grid', 200, 40, { name: 'Utility 33 kV', kv: '33', skMax: '750', xr: '10' }));
    const qg = add(E('cb', 200, 120, { name: 'Utility CB' }));
    add(E('relay', 300, 84, { name: 'R-GRID', cb: qg.id }));
    add(E('bus', 120, 160, { name: '33 kV bus', kv: '33', sub: '33 kV Swbd' }, { w: 420 }));
    const qt = add(E('cb', 200, 200, { name: 'Q-T1 HV' }));
    add(E('relay', 300, 176, { name: 'R-T1HV', cb: qt.id }));
    add(E('tx', 200, 280, { name: 'T1', mva: '20', hvKv: '33', lvKv: '11', z: '10', xr: '15', vg: 'Dyn11', lvEarth: 'Resistance', lvRn: '6.35' }));
    const qi = add(E('cb', 200, 360, { name: 'Q-INC' }));
    add(E('relay', 300, 336, { name: 'R-INC', cb: qi.id }));
    add(E('bus', 120, 400, { name: '11 kV SB1', kv: '11', sub: '11 kV Swbd SB1' }, { w: 480 }));
    const qf = add(E('cb', 440, 440, { name: 'Q-F1' }));
    add(E('relay', 540, 416, { name: 'R-F1', cb: qf.id }));
    add(E('cable', 440, 520, { name: 'F1', desc: '3c 185 mm² Cu XLPE', len: '2', r1: '0.128', x1: '0.105', r0: '0.32', x0: '0.315', csa: '185' }));
    add(E('bus', 380, 560, { name: 'PS1 11 kV', kv: '11', sub: 'PS1 package substation' }, { w: 160 }));
    add(E('sw', 440, 580, { name: 'RMU' }));
    add(E('tx', 440, 640, { name: 'T2', mva: '1.6', hvKv: '11', lvKv: '0.415', z: '6.25', xr: '7', vg: 'Dyn11' }));
    add(E('lvcb', 440, 720, { name: 'Q1', frame: 'ACB' }));
    add(E('bus', 360, 760, { name: 'LV MSB', kv: '0.415', sub: 'PS1 LV MSB' }, { w: 260 }));
    add(E('lvcb', 520, 800, { name: 'Q2', frame: 'MCCB' }));
    add(E('cable', 520, 880, { name: 'SDB-1 cable', desc: '4c 240 mm² Cu XLPE', len: '0.08', r1: '0.0982', x1: '0.0756', r0: '0.3928', x0: '0.3024', csa: '240' }));
    add(E('bus', 460, 920, { name: 'SDB-1', kv: '0.415', sub: 'SDB-1' }, { w: 160 }));
    add(E('fuse', 560, 940, { name: 'FU1', rating: '63' }));
    add(E('load', 560, 1000, { name: '63 A final circuit' }));
    els.forEach(e => { if (!e.links) delete e.links; if (e.type !== 'bus') delete e.w; });
    return { els, wires: [] };
}

function loadExampleNetwork() {
    const ex = exampleNetworkData();
    project.network.els = ex.els; project.network.wires = ex.wires;
    sldUI.sel.clear(); sldUI.selWires.clear();
    commit(); netAction('fit'); renderNetPanel();
    showToast('Example 33/11 kV network added. Select a relay, LV breaker or fuse and use <b>Add to tab</b> to link it to a TCC tab.', [{ label: 'Undo', onClick: undo }]);
}
