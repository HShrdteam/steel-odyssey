import './firebase.js';   // Firebase 초기화 및 window.storage 등록
import React, { useState, useEffect, useMemo, useCallback } from "react";

/* ============================================================
   Steel Odyssey Game Manager  ·  화폐 단위: HB
   Game 1 (1~9회기 점수 + 10회기 연습) / Game 2 (11~19) / Game 3 (20~28)
   ============================================================ */

/* ---------- 설비(공정) 정의 : 원본 요구사항 기준 ---------- */
const G1_EAF = ["철근", "형강", "특수강"];   // 전기로 공정
const G1_BF = ["후판", "열연", "냉연"];      // 고로 공정

// Game 2 입력 항목
const G2_ITEMS = [
  { k: "rebar",   label: "철근/형강",        step: 1 / 3, grp: "전기로" },
  { k: "special", label: "특수강",           step: 1 / 3, grp: "전기로" },
  { k: "plate",   label: "후판/열연",        step: 1 / 4, grp: "고로" },
  { k: "cold",    label: "냉연",             step: 1 / 4, grp: "고로" },
  { k: "complex", label: "복합프로세스(냉연)", step: 1 },
  { k: "hyarc",   label: "Hy-Arc",           step: 1 },
];

// Game 3 입력 항목
const G3_ITEMS = [
  { k: "rebar",   label: "철근/형강",        step: 1 / 3, grp: "전기로" },
  { k: "special", label: "특수강",           step: 1 / 3, grp: "전기로" },
  { k: "plate",   label: "후판/열연",        step: 1 / 4, grp: "고로" },
  { k: "cold",    label: "냉연",             step: 1 / 4, grp: "고로" },
  { k: "complex", label: "복합프로세스(냉연)", step: 1 },
  { k: "hyP",     label: "Hy-Arc(후판)",      step: 1 },
  { k: "hyH",     label: "Hy-Arc(열연)",      step: 1 },
  { k: "hyC",     label: "Hy-Arc(냉연)",      step: 1 },
  { k: "h2P",     label: "H2-DRI-EAF(후판)",  step: 1 },
  { k: "h2H",     label: "H2-DRI-EAF(열연)",  step: 1 },
  { k: "h2C",     label: "H2-DRI-EAF(냉연)",  step: 1 },
];

// 10회기 기준 이익단가표 (요구사항 6-6) — 값이 없는 항목은 0으로 두고 직접 입력
const DEFAULT_PRICE = { rebar: 1, special: 2, plate: 4, cold: 5, complex: 0, hyarc: 0, hyP: 0, hyH: 0, hyC: 0, h2P: 0, h2H: 0, h2C: 0 };
const ZERO_PRICE = Object.fromEntries(Object.keys(DEFAULT_PRICE).map((k) => [k, 0]));

// 탄소배출권 상수 (요구사항 7-7) — 회기 구간별 자동 적용
function carbonConst(turn) {
  if (turn >= 26) return { alloc: 8, price: 2 };
  if (turn >= 23) return { alloc: 15, price: 2 };
  return { alloc: 22, price: 1 };
}

const BLOCKS_G2 = [[11, 13], [14, 16], [17, 19]];
const BLOCKS_G3 = [[20, 22], [23, 25], [26, 28]];

/* ---------- 기본 레코드 ---------- */
const emptyRec = () => ({
  g1: { eafB: [0, 0, 0], eafO: [0, 0, 0], bfB: [0, 0, 0], bfO: [0, 0, 0] },
  q: { rebar: 0, special: 0, plate: 0, cold: 0, complex: 0, hyarc: 0, hyP: 0, hyH: 0, hyC: 0, h2P: 0, h2H: 0, h2C: 0 },
  us: 0, loan: 0, techExport: false, rnd: 0,
});
const uid = () => Math.random().toString(36).slice(2, 8);
const clone = (o) => JSON.parse(JSON.stringify(o));

/* ---------- 숫자 표시 ---------- */
// 수량: 1/3, 1/4 단위를 분수로 보기 좋게 (예: 1⅓)
function fq(v) {
  if (v == null) return "0";
  const t = Math.round(v * 12);
  const w = Math.trunc(t / 12), r = Math.abs(t % 12);
  const fr = { 0: "", 3: "¼", 4: "⅓", 6: "½", 8: "⅔", 9: "¾" }[r];
  if (fr === undefined) return String(Math.round(v * 100) / 100);
  if (w === 0 && fr) return (v < 0 ? "-" : "") + fr;
  return String(w) + fr;
}
// 금액(HB): 소수점 정리
const hb = (v) => String(Math.round(v * 100) / 100);

/* ---------- 계산 로직 ---------- */
function calcG1(g1) {
  const built = [...g1.eafB, ...g1.bfB].reduce((a, b) => a + b, 0);
  const oper = [...g1.eafO, ...g1.bfO].reduce((a, b) => a + b, 0);
  const eafPf = g1.eafB.every((n) => n >= 1);  // 전 공정 '건설' 시 포트폴리오
  const bfPf = g1.bfB.every((n) => n >= 1);
  const bonus = (eafPf ? 4 : 0) + (bfPf ? 4 : 0);
  return { built, oper, eafPf, bfPf, bonus, total: built + oper + bonus };
}
// Game 2 (10회기 연습 포함) : A = Σ(갯수×단가) + 미국법인×10(16회기~), B = 대출×2
function calcG2(rec, price, turn) {
  const p = {};
  let sum = 0;
  G2_ITEMS.forEach(({ k }) => { p[k] = (rec.q[k] || 0) * (price[k] || 0); sum += p[k]; });
  const usOk = turn >= 16;
  const usP = usOk ? rec.us * 10 : 0;
  const A = sum + usP, B = rec.loan * 2;
  return { p, usP, usOk, A, B, total: A - B };
}
// Game 3 : 탄소배출권 = {무상할당 − 고로공정(후판/열연+냉연)×8} × 거래액
function calcG3(rec, price, turn) {
  const p = {};
  let sum = 0;
  G3_ITEMS.forEach(({ k }) => { p[k] = (rec.q[k] || 0) * (price[k] || 0); sum += p[k]; });
  const usP = rec.us * 10;
  const cc = carbonConst(turn);
  const bfCnt = (rec.q.plate || 0) + (rec.q.cold || 0);
  const carbonRaw = (cc.alloc - bfCnt * 8) * cc.price;
  const carbonIncome = Math.max(0, carbonRaw);
  const fine = Math.max(0, -carbonRaw);
  const exportP = turn >= 26 && rec.techExport ? 10 : 0;
  const rndP = turn === 28 ? (rec.rnd || 0) * 10 : 0;
  const etc = exportP + rndP;
  const interest = rec.loan * 2;
  const A = sum + usP + carbonIncome + etc;
  const B = fine + interest;
  return { p, usP, cc, bfCnt, carbonRaw, carbonIncome, fine, exportP, rndP, etc, interest, A, B, total: A - B };
}
// 회기별 결과값 (누적/순위용) — 10회기는 연습이므로 누적 제외
function turnValue(rec, price, turn) {
  if (!rec) return null;
  if (turn <= 9) return calcG1(rec.g1).total;
  if (turn === 10) return null;
  if (turn <= 19) return calcG2(rec, price, turn).total;
  return calcG3(rec, price, turn).total;
}

/* ---------- 작은 UI 부품 ---------- */
function Stepper({ label, value, step = 1, onChange, sub }) {
  const set = (v) => onChange(Math.max(0, Math.round(v * 1200) / 1200));
  return (
    <div className="stp">
      <div className="stp-label">{label}{sub && <em>{sub}</em>}</div>
      <div className="stp-row">
        <button className="stp-btn" onClick={() => set(value - step)} aria-label={label + " 감소"}>−</button>
        <input className="stp-val" type="number" inputMode="decimal" step="any" value={Math.round(value * 100) / 100}
          onChange={(e) => { const n = parseFloat(e.target.value); set(isNaN(n) ? 0 : n); }} />
        <button className="stp-btn stp-plus" onClick={() => set(value + step)} aria-label={label + " 증가"}>＋</button>
      </div>
      <div className="stp-fq">{fq(value)} {step !== 1 && <span className="dim">(±{step === 1 / 3 ? "⅓" : "¼"})</span>}</div>
    </div>
  );
}
function Mini({ value, onChange, max = 99 }) {
  return (
    <span className="mini-stp">
      <button onClick={() => onChange(Math.max(0, value - 1))}>−</button>
      <b>{value}</b>
      <button onClick={() => onChange(Math.min(max, value + 1))}>＋</button>
    </span>
  );
}
function HB({ v, sign }) {
  if (v == null) return <span className="dim">–</span>;
  const cls = v > 0 ? "pos" : v < 0 ? "neg" : "";
  return <span className={"num " + cls}>{sign && v > 0 ? "+" : ""}{hb(v)}</span>;
}

/* ============================================================ */
export default function App() {
  const [meta, setMeta] = useState(null);
  const [store, setStore] = useState({ records: {}, prices: {} }); // 현재 차수 데이터
  const [sid, setSid] = useState(null);
  const [team, setTeam] = useState(0);
  const [comp, setComp] = useState(0);
  const [tab, setTab] = useState("g1");
  const [turn, setTurn] = useState(1);
  const [view, setView] = useState("input");
  const [showPrice, setShowPrice] = useState(false);
  const [rankTurn, setRankTurn] = useState(11);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState("");
  const [admin, setAdmin] = useState(false);      // 관리자 모드 잠금 해제 여부
  const [pinInput, setPinInput] = useState("");
  const [renaming, setRenaming] = useState(false); // 회사명 변경 입력창 표시
  const [nameDraft, setNameDraft] = useState("");
  const [confirmDel, setConfirmDel] = useState(false); // 차수 삭제 확인 단계

  /* ---------- 저장소 ---------- */
  useEffect(() => {
    (async () => {
      let m = null;
      try { const r = await window.storage.get("sog2-meta"); if (r) m = JSON.parse(r.value); } catch (e) { }
      if (!m) {
        m = {
          sessions: [{
            id: uid(), name: "1차수",
            teams: [1, 2, 3, 4].map((n) => ({ name: n + "조", companies: ["A사", "B사", "C사", "D사"] })),
          }],
        };
      }
      if (!m.adminPin) m.adminPin = "0000";
      setMeta(m); setSid(m.sessions[0].id); setLoading(false);
    })();
  }, []);
  useEffect(() => {
    if (!sid) return;
    (async () => {
      let d = { records: {}, prices: {} };
      try { const r = await window.storage.get("sog2-data-" + sid); if (r) d = JSON.parse(r.value); } catch (e) { }
      setStore({ records: d.records || {}, prices: d.prices || {} });
      setTeam(0); setComp(0);
    })();
  }, [sid]);

  const saveMeta = useCallback(async (m) => {
    setMeta(m);
    try { await window.storage.set("sog2-meta", JSON.stringify(m)); } catch (e) { console.error(e); }
  }, []);
  const saveStore = useCallback(async (d) => {
    setStore(d);
    try { await window.storage.set("sog2-data-" + sid, JSON.stringify(d)); } catch (e) { console.error(e); }
  }, [sid]);
  const flash = (m) => { setToast(m); setTimeout(() => setToast(""), 1800); };

  if (loading || !meta) return <div className="shell"><style>{CSS}</style><div className="loading">저장된 데이터를 불러오는 중…</div></div>;

  const session = meta.sessions.find((s) => s.id === sid) || meta.sessions[0];
  const teams = session.teams;
  const companies = teams[team]?.companies || [];
  const ck = team + "-" + comp;                       // 회사 키
  const rkey = (t) => ck + "|" + t;
  const rec = store.records[rkey(turn)] || emptyRec();
  const priceLoaded = (t) => t <= 10 || !!store.prices[t];   // 단가표가 '열린' 회기인지
  const priceOf = (t) => t <= 10
    ? { ...DEFAULT_PRICE, ...(store.prices[t] || {}) }        // 10회기: 기준 단가표 공개
    : { ...ZERO_PRICE, ...(store.prices[t] || {}) };          // 이후: 열기 전까지 0으로 계산
  const price = priceOf(turn);

  /* ---------- 데이터 조작 ---------- */
  const updateRec = (patch) => saveStore({ ...store, records: { ...store.records, [rkey(turn)]: { ...clone(rec), ...patch } } });
  const updateQ = (k, v) => updateRec({ q: { ...rec.q, [k]: v } });
  const updateG1 = (field, i, v) => {
    const g1 = clone(rec.g1); g1[field][i] = v;
    // 가동 수는 건설 수를 넘지 않도록 자동 보정
    if (field === "eafB" && g1.eafO[i] > v) g1.eafO[i] = v;
    if (field === "bfB" && g1.bfO[i] > v) g1.bfO[i] = v;
    updateRec({ g1 });
  };
  const updatePrice = (k, v) => saveStore({ ...store, prices: { ...store.prices, [turn]: { ...price, [k]: v } } });
  const copyPrevPrice = () => {
    if (turn <= 10) return;
    if (!priceLoaded(turn - 1)) { flash((turn - 1) + "회기 단가표가 아직 열리지 않았어요. 이전 회기부터 진행해 주세요"); return; }
    saveStore({ ...store, prices: { ...store.prices, [turn]: priceOf(turn - 1) } });
    flash((turn - 1) + "회기 이익단가표를 불러왔어요. 바뀐 단가만 수정하세요");
  };
  const startBlankPrice = () => {
    saveStore({ ...store, prices: { ...store.prices, [turn]: { ...ZERO_PRICE } } });
    flash(turn + "회기 단가표를 열었어요. 단가를 직접 입력하세요");
  };
  const copyPrevTurn = () => {
    const prev = store.records[rkey(turn - 1)];
    if (!prev) { flash((turn - 1) + "회기에 저장된 데이터가 없어요"); return; }
    const next = { ...store, records: { ...store.records, [rkey(turn)]: clone(prev) } };
    if (!store.prices[turn] && turn > 11) next.prices = { ...store.prices, [turn]: priceOf(turn - 1) };
    saveStore(next);
    flash((turn - 1) + "회기 데이터를 불러왔어요. 바뀐 부분만 수정하세요");
  };
  const commitTurn = () => {
    saveStore({ ...store, records: { ...store.records, [rkey(turn)]: clone(rec) } });
    flash(turn + "회기 · " + teams[team].name + " " + companies[comp] + " 저장 완료 ✓");
  };

  const setTabGo = (t) => {
    setTab(t); setView("input");
    if (t === "g1") setTurn(10);
    if (t === "g2" && (turn < 11 || turn > 19)) setTurn(11);
    if (t === "g3" && (turn < 20 || turn > 28)) setTurn(20);
  };
  const addSession = () => {
    const s = { id: uid(), name: (meta.sessions.length + 1) + "차수", teams: [1, 2, 3, 4].map((n) => ({ name: n + "조", companies: ["A사", "B사", "C사", "D사"] })) };
    saveMeta({ ...meta, sessions: [...meta.sessions, s] }); setSid(s.id);
  };
  const deleteSession = async () => {
    const delId = sid, delName = session.name;
    let remain = meta.sessions.filter((s) => s.id !== delId);
    let msg = "'" + delName + "'와 해당 차수의 모든 기록을 삭제했어요";
    if (remain.length === 0) {
      // 마지막 차수를 삭제한 경우: 빈 새 차수를 자동으로 만들어 초기 상태로
      remain = [{ id: uid(), name: "1차수", teams: [1, 2, 3, 4].map((n) => ({ name: n + "조", companies: ["A사", "B사", "C사", "D사"] })) }];
      msg = "'" + delName + "'를 삭제했어요. 새로운 1차수가 준비되었습니다";
    }
    const m = { ...meta, sessions: remain };
    await saveMeta(m);
    try { await window.storage.delete("sog2-data-" + delId); } catch (e) { /* 저장 데이터가 없던 경우 */ }
    setConfirmDel(false);
    setSid(remain[0].id);
    flash(msg);
  };
  const addTeam = () => {
    if (teams.length >= 5) { flash("조는 최대 5개까지 구성할 수 있어요"); return; }
    const s2 = clone(session); s2.teams.push({ name: (teams.length + 1) + "조", companies: ["A사", "B사", "C사"] });
    saveMeta({ ...meta, sessions: meta.sessions.map((s) => (s.id === sid ? s2 : s)) });
  };
  // (관리자) 조 삭제 / 조별 회사 수 조정 (3~4개)
  const removeTeam = () => {
    if (teams.length <= 1) { flash("조는 최소 1개가 필요해요"); return; }
    const s2 = clone(session); s2.teams.pop();
    saveMeta({ ...meta, sessions: meta.sessions.map((s) => (s.id === sid ? s2 : s)) });
    if (team >= s2.teams.length) { setTeam(0); setComp(0); }
  };
  const setCompanyCount = (ti, n) => {
    if (n < 3 || n > 4) { flash("조당 회사는 3개 또는 4개로 구성할 수 있어요"); return; }
    const s2 = clone(session); const t = s2.teams[ti];
    while (t.companies.length < n) t.companies.push(String.fromCharCode(65 + t.companies.length) + "사");
    while (t.companies.length > n) t.companies.pop();
    saveMeta({ ...meta, sessions: meta.sessions.map((s) => (s.id === sid ? s2 : s)) });
    if (ti === team && comp >= n) setComp(0);
  };
  // (학습자) 자기 회사명 변경
  const renameCompany = () => {
    const name = nameDraft.trim();
    if (!name) { flash("회사 이름을 입력해 주세요"); return; }
    const s2 = clone(session); s2.teams[team].companies[comp] = name;
    saveMeta({ ...meta, sessions: meta.sessions.map((s) => (s.id === sid ? s2 : s)) });
    setRenaming(false);
    flash("회사명을 '" + name + "'(으)로 변경했어요");
  };

  /* ---------- 전 회사 목록 & 누적 계산 ---------- */
  const allCompanies = [];
  teams.forEach((t, ti) => t.companies.forEach((c, ci) => allCompanies.push({ key: ti + "-" + ci, team: t.name, name: c, ti })));

  const sumRange = (key, lo, hi) => {
    let s = 0, any = false;
    for (let t = lo; t <= hi; t++) {
      const r = store.records[key + "|" + t];
      const v = turnValue(r, priceOf(t), t);
      if (v != null) { s += v; any = true; }
    }
    return any ? s : null;
  };

  /* ---------- CSV 다운로드 (상세 원본) ---------- */
  const downloadCSV = () => {
    const head = ["차수", "조", "회사", "회기", "게임",
      "철근/형강", "특수강", "후판/열연", "냉연", "복합프로세스", "Hy-Arc", "Hy-Arc(후판)", "Hy-Arc(열연)", "Hy-Arc(냉연)", "H2DRIEAF(후판)", "H2DRIEAF(열연)", "H2DRIEAF(냉연)",
      "미국법인", "대출갯수", "해외기술수출", "R&D카드",
      "G1건설", "G1가동", "G1가점", "탄소거래수익", "탄소과징금", "이익소계A", "지출소계B", "합계"];
    const rows = [head];
    allCompanies.forEach((c) => {
      for (let t = 1; t <= 28; t++) {
        const r = store.records[c.key + "|" + t];
        if (!r) continue;
        const pr = priceOf(t);
        let row = [session.name, c.team, c.name, t, t <= 10 ? "Game1" : t <= 19 ? "Game2" : "Game3"];
        const q = r.q || {};
        row = row.concat([q.rebar, q.special, q.plate, q.cold, q.complex, q.hyarc, q.hyP, q.hyH, q.hyC, q.h2P, q.h2H, q.h2C].map((v) => v || 0));
        row.push(r.us || 0, r.loan || 0, r.techExport ? "Y" : "", r.rnd || 0);
        if (t === 10) { const g1v = calcG1(r.g1); const g = calcG2(r, pr, t); row.push(g1v.built, g1v.oper, g1v.bonus, "", "", hb(g.A), hb(g.B), hb(g.total) + "(연습)"); }
        else if (t <= 19) { const g = calcG2(r, pr, t); row.push("", "", "", "", "", hb(g.A), hb(g.B), hb(g.total)); }
        else { const g = calcG3(r, pr, t); row.push("", "", "", hb(g.carbonIncome), hb(g.fine), hb(g.A), hb(g.B), hb(g.total)); }
        rows.push(row);
      }
    });
    const csv = "\uFEFF" + rows.map((r) => r.join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "SteelOdyssey_" + session.name + ".csv"; a.click();
    URL.revokeObjectURL(url);
  };

  /* ---------- 회기 칩 ---------- */
  const turnChips = (lo, hi) => {
    const arr = []; for (let t = lo; t <= hi; t++) arr.push(t);
    return (
      <div className="chips">
        {arr.map((t) => (
          <button key={t} className={"chip" + (t === turn ? " chip-on" : "") + (t === 10 ? " chip-prac" : "")} onClick={() => setTurn(t)}>
            {t}{t === 10 && <small>연습</small>}
            {store.records[rkey(t)] && <span className="chip-dot" />}
          </button>
        ))}
      </div>
    );
  };

  const segBar = (tableName) => (
    <div className="seg">
      <button className={"seg-btn" + (view === "input" ? " on" : "")} onClick={() => setView("input")}>입력 폼</button>
      <button className={"seg-btn" + (view === "table" ? " on" : "")} onClick={() => setView("table")}>{tableName}</button>
    </div>
  );
  const formHead = (lo) => (
    <div className="form-head">
      <button className="btn ghost" onClick={copyPrevTurn} disabled={turn === lo}>↩ 이전 회기 불러오기</button>
      <button className="btn primary" onClick={commitTurn}>{turn}회기 입력 완료 · 저장</button>
    </div>
  );

  /* ---------- 이익단가표 패널 (Game 2·3) ---------- */
  const priceKeys = turn >= 20 ? G3_ITEMS : G2_ITEMS;
  const opened = priceLoaded(turn);
  const pricePanel = (
    <div className="pricebox">
      <button className="pricebox-head" onClick={() => setShowPrice(!showPrice)}>
        <span>💰 {turn}회기 이익단가표 {opened ? <span className="dim">(단위: HB)</span> : <span className="lock">🔒 미공개</span>}</span>
        <span>{showPrice ? "▲ 접기" : "▼ 열기"}</span>
      </button>
      {showPrice && (
        <div className="pricebox-body">
          {!opened ? (
            <>
              <p className="dim small" style={{ marginBottom: 8 }}>
                이 회기의 이익단가표는 아직 공개되지 않았어요. 회기를 시작할 때 아래 버튼으로 이전 회기 단가를 불러온 뒤, 변경된 단가만 수정하세요. (열기 전에는 모든 단가가 0으로 계산됩니다)
              </p>
              <div className="form-head">
                <button className="btn ghost slim" onClick={copyPrevPrice}>↩ 이전 회기 단가 불러오기</button>
                <button className="btn ghost slim" onClick={startBlankPrice}>✎ 단가 직접 입력 시작</button>
              </div>
            </>
          ) : (
            <>
              {turn > 10 && <button className="btn ghost slim" onClick={copyPrevPrice}>↩ 이전 회기 단가 다시 불러오기</button>}
              <div className="price-grid">
                {priceKeys.map(({ k, label }) => (
                  <label key={k}>{label}
                    <input type="number" inputMode="decimal" step="any" value={price[k]}
                      onChange={(e) => updatePrice(k, parseFloat(e.target.value) || 0)} />
                  </label>
                ))}
              </div>
              {turn <= 10 && <p className="dim small">기준 단가(10회기): 철근/형강 1 · 특수강 2 · 후판/열연 4 · 냉연 5 HB</p>}
            </>
          )}
        </div>
      )}
    </div>
  );

  /* ---------- Game 2/3 형태의 이익 입력 폼 ---------- */
  const g2c = calcG2(rec, price, turn);
  const g3c = calcG3(rec, price, turn);
  const profitForm = (isG3) => (
    <>
      {formHead(isG3 ? 20 : turn === 10 ? 10 : 11)}
      {turn === 10 && <div className="banner">🎓 10회기는 이익 입력 <b>연습 회기</b>입니다. 점수·누적에 포함되지 않아요.</div>}
      {pricePanel}
      <div className="stp-grid">
        {(isG3 ? G3_ITEMS : G2_ITEMS).map(({ k, label, step, grp }) => (
          <Stepper key={k} label={label} sub={grp ? " · " + grp : ""} step={step} value={rec.q[k] || 0} onChange={(v) => updateQ(k, v)} />
        ))}
        {turn >= 16 && <Stepper label="미국법인 (×10 HB)" step={1} value={rec.us} onChange={(v) => updateRec({ us: v })} />}
        <Stepper label="대출 갯수 (이자 ×2 HB)" step={1} value={rec.loan} onChange={(v) => updateRec({ loan: v })} />
      </div>

      {isG3 && !opened && (
        <div className="warn">탄소배출권 거래 결과는 이 회기의 이익단가표를 <b>불러오거나 조정한 뒤</b>에 표시됩니다.</div>
      )}
      {isG3 && opened && (
        <>
          <div className={"carbon " + (g3c.carbonRaw >= 0 ? "carbon-pos" : "carbon-neg")}>
            <div className="carbon-title">{g3c.carbonRaw >= 0 ? "탄소배출권 거래수익" : "탄소배출권 과징금"}</div>
            <div className="carbon-amount"><HB v={g3c.carbonRaw} sign /> HB</div>
            <div className="carbon-formula num">
              {"{"}무상할당 {g3c.cc.alloc} − 고로공정(후판/열연+냉연) {fq(g3c.bfCnt)} × 8{"}"} × 거래액 {g3c.cc.price} HB
            </div>
          </div>
          {turn >= 26 && (
            <div className="etcbox">
              <label className="check-line">
                <input type="checkbox" checked={rec.techExport} onChange={(e) => updateRec({ techExport: e.target.checked })} />
                해외기술 수출 (체크 시 +10 HB · 26~28회기 매 회기 확인)
              </label>
              {turn === 28 && (
                <div className="check-line">
                  <span>R&D 인증카드 갯수 (×10 HB · 28회기 종료 후 최종 반영)</span>
                  <Mini value={rec.rnd} onChange={(v) => updateRec({ rnd: v })} />
                </div>
              )}
            </div>
          )}
        </>
      )}

      <div className="total-bar">
        {isG3
          ? <span className="num">이익소계 A {hb(g3c.A)} − 지출소계 B {hb(g3c.B)} <em>(과징금 {hb(g3c.fine)} + 이자 {hb(g3c.interest)})</em></span>
          : <span className="num">이익소계 A {hb(g2c.A)} − 대출이자 B {hb(g2c.B)}</span>}
        <strong className="molten num">{hb(isG3 ? g3c.total : g2c.total)} HB</strong>
      </div>
    </>
  );

  /* ---------- 이익 정산표 : 회기가 행(가로형 표) ---------- */
  const settleG2 = () => {
    const turns = []; for (let t = 10; t <= 19; t++) turns.push(t);
    const blocks = BLOCKS_G2;
    return (
      <div className="tbl-wrap">
        <div className="tbl-title num">{teams[team].name} {companies[comp]} · Game 2 이익 정산표 <span className="dim">(단위: HB)</span></div>
        <table className="tbl">
          <thead><tr>
            <th className="stick">회기</th>
            {G2_ITEMS.map((i) => <th key={i.k}>{i.label}</th>)}
            <th>미국법인</th><th>이익소계(A)</th><th>대출이자(B)</th><th>합계(A−B)</th>
          </tr></thead>
          <tbody>
            {turns.map((t) => {
              const r = store.records[rkey(t)];
              const c = r ? calcG2(r, priceOf(t), t) : null;
              return (
                <tr key={t} className={t === 10 ? "row-prac" : ""}>
                  <td className="stick" onClick={() => { setTurn(t); setView("input"); }}>{t}{t === 10 && " (연습)"}</td>
                  {G2_ITEMS.map((i) => <td key={i.k}>{c ? <HB v={c.p[i.k]} /> : <span className="dim">–</span>}</td>)}
                  <td>{c ? <HB v={c.usP} /> : <span className="dim">–</span>}</td>
                  <td>{c ? <b><HB v={c.A} /></b> : <span className="dim">–</span>}</td>
                  <td>{c ? <HB v={c.B} /> : <span className="dim">–</span>}</td>
                  <td>{c ? <b><HB v={c.total} /></b> : <span className="dim">–</span>}</td>
                </tr>
              );
            })}
            {blocks.map(([lo, hi]) => {
              const s = sumRange(ck, lo, hi);
              return (
                <tr key={lo} className="row-block">
                  <td className="stick">{lo}~{hi} 누적</td>
                  <td colSpan={G2_ITEMS.length + 3} className="dim">구간 누적이익</td>
                  <td><b><HB v={s} /></b></td>
                </tr>
              );
            })}
            <tr className="row-total">
              <td className="stick">Game 2 합계</td>
              <td colSpan={G2_ITEMS.length + 3} className="dim">11~19회기 누적이익 (10회기 연습 제외)</td>
              <td><b><HB v={sumRange(ck, 11, 19)} /></b></td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  };

  const settleG3 = () => {
    const turns = []; for (let t = 20; t <= 28; t++) turns.push(t);
    const notes = [];
    turns.forEach((t) => {
      const r = store.records[rkey(t)];
      if (!r || !priceLoaded(t)) return;   // 진행(단가표 공개)된 회기만 주석 노출
      const c = calcG3(r, priceOf(t), t);
      notes.push(
        <li key={"c" + t} className="num">
          {t}회기 탄소배출권: {"{"}{c.cc.alloc} − {fq(c.bfCnt)}×8{"}"} × {c.cc.price} = <HB v={c.carbonRaw} sign /> HB → {c.carbonRaw >= 0 ? "거래수익" : "과징금"}
        </li>
      );
      if (c.exportP) notes.push(<li key={"e" + t} className="num">{t}회기 기타활동수익: 해외기술 수출 +10 HB</li>);
      if (c.rndP) notes.push(<li key={"r" + t} className="num">{t}회기 기타활동수익: R&D 인증카드 {r.rnd}장 × 10 = +{hb(c.rndP)} HB (28회기 종료 후 최종 반영)</li>);
    });
    // 무상할당액·거래액은 해당 구간의 단가표가 한 번이라도 열린 뒤에만 공개
    const revealed = BLOCKS_G3.filter(([lo, hi]) => {
      for (let t = lo; t <= hi; t++) if (priceLoaded(t)) return true;
      return false;
    });
    return (
      <div>
        <div className="tbl-wrap">
          <div className="tbl-title num">{teams[team].name} {companies[comp]} · Game 3 이익 정산표 <span className="dim">(단위: HB)</span></div>
          <table className="tbl">
            <thead><tr>
              <th className="stick">회기</th>
              {G3_ITEMS.map((i) => <th key={i.k}>{i.label}</th>)}
              <th>미국법인</th><th>탄소배출권 거래수익</th><th>기타활동수익</th><th>이익소계(A)</th>
              <th>대출이자</th><th>탄소배출권 과징금</th><th>지출소계(B)</th><th>합계(A−B)</th>
            </tr></thead>
            <tbody>
              {turns.map((t) => {
                const r = store.records[rkey(t)];
                const c = r ? calcG3(r, priceOf(t), t) : null;
                return (
                  <tr key={t}>
                    <td className="stick" onClick={() => { setTurn(t); setView("input"); }}>{t}</td>
                    {G3_ITEMS.map((i) => <td key={i.k}>{c ? <HB v={c.p[i.k]} /> : <span className="dim">–</span>}</td>)}
                    <td>{c ? <HB v={c.usP} /> : <span className="dim">–</span>}</td>
                    <td>{c ? <HB v={c.carbonIncome} /> : <span className="dim">–</span>}</td>
                    <td>{c ? <HB v={c.etc} /> : <span className="dim">–</span>}</td>
                    <td>{c ? <b><HB v={c.A} /></b> : <span className="dim">–</span>}</td>
                    <td>{c ? <HB v={c.interest} /> : <span className="dim">–</span>}</td>
                    <td>{c ? <HB v={c.fine} /> : <span className="dim">–</span>}</td>
                    <td>{c ? <HB v={c.B} /> : <span className="dim">–</span>}</td>
                    <td>{c ? <b><HB v={c.total} /></b> : <span className="dim">–</span>}</td>
                  </tr>
                );
              })}
              {BLOCKS_G3.map(([lo, hi]) => (
                <tr key={lo} className="row-block">
                  <td className="stick">{lo}~{hi} 누적</td>
                  <td colSpan={G3_ITEMS.length + 8} className="dim">구간 누적이익</td>
                  <td><b><HB v={sumRange(ck, lo, hi)} /></b></td>
                </tr>
              ))}
              <tr className="row-total">
                <td className="stick">최종 누적</td>
                <td colSpan={G3_ITEMS.length + 8} className="dim">Game 2+3 (11~28회기) 누적이익 — 최종 우승 판단 기준</td>
                <td><b><HB v={sumRange(ck, 11, 28)} /></b></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="notes">
          <div className="notes-title">※ 산식 주석</div>
          <p className="num dim">
            탄소배출권 = {"{"}무상할당액 − (해당 회기 고로공정(후판/열연, 냉연) 갯수 × 8){"}"} × 거래액
            {revealed.map(([lo, hi]) => {
              const cc = carbonConst(lo);
              return <span key={lo}> · {lo}~{hi}회기: 할당 {cc.alloc}/거래액 {cc.price}</span>;
            })}
            {revealed.length < BLOCKS_G3.length && <span> · 이후 구간의 할당액/거래액은 해당 회기 진행 시 공개됩니다</span>}
          </p>
          {notes.length > 0 ? <ul>{notes}</ul> : <p className="dim">회기가 진행되어 데이터가 입력되면 회기별 산식이 여기에 표시됩니다.</p>}
        </div>
      </div>
    );
  };

  /* ---------- 공통 집계 ---------- */
  const buildRows = () => allCompanies.map((c) => ({
    ...c,
    g1: (() => { const r = store.records[c.key + "|10"]; return r ? calcG1(r.g1).total : null; })(),
    b1: sumRange(c.key, 11, 13), b2: sumRange(c.key, 14, 16), b3: sumRange(c.key, 17, 19),
    g2: sumRange(c.key, 11, 19),
    b4: sumRange(c.key, 20, 22), b5: sumRange(c.key, 23, 25), b6: sumRange(c.key, 26, 28),
    g3: sumRange(c.key, 20, 28),
    fin: sumRange(c.key, 11, 28),
  }));

  /* ---------- (학습자) 순위 탭 : 회기별 순위만 공개 ---------- */
  const rankTab = () => {
    const perTurn = allCompanies.map((c) => ({ ...c, v: turnValue(store.records[c.key + "|" + rankTurn], priceOf(rankTurn), rankTurn) }))
      .filter((r) => r.v != null).sort((a, b) => b.v - a.v);
    const rankTurns = []; for (let t = 11; t <= 28; t++) rankTurns.push(t);
    return (
      <>
        <h2 className="sec" style={{ marginTop: 0 }}>회기별 이익 순위 <span className="dim">(전체 회사 · HB)</span></h2>
        <div className="chips">
          {rankTurns.map((t) => <button key={t} className={"chip" + (t === rankTurn ? " chip-on" : "")} onClick={() => setRankTurn(t)}>{t}</button>)}
        </div>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th className="stick">순위</th><th>조</th><th>회사</th><th>{rankTurn}회기 이익</th></tr></thead>
            <tbody>
              {perTurn.length ? perTurn.map((r, i) => (
                <tr key={r.key}><td className="stick">{i + 1}위</td><td>{r.team}</td><td>{r.name}</td><td><b><HB v={r.v} /></b></td></tr>
              )) : <tr><td colSpan={4} className="dim" style={{ textAlign: "center" }}>이 회기에 입력된 데이터가 없어요</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="hint">최종 우승 순위와 누적 집계는 진행자(관리자)가 발표합니다. 각 게임 탭의 '이익 정산표'에서 우리 회사의 회기별 이익은 언제든 확인할 수 있어요.</p>
      </>
    );
  };

  /* ---------- (관리자) 페이지 ---------- */
  const adminTab = () => {
    if (!admin) {
      return (
        <div className="pin-wrap">
          <div className="card pin-card">
            <h3>🔒 관리자 페이지</h3>
            <p className="dim small" style={{ margin: "6px 0 10px" }}>진행자 전용 화면입니다. 비밀번호를 입력하세요. (최초 비밀번호: 0000)</p>
            <input className="pin-input" type="password" inputMode="numeric" placeholder="비밀번호" value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { if (pinInput === meta.adminPin) { setAdmin(true); setPinInput(""); } else flash("비밀번호가 일치하지 않아요"); } }} />
            <button className="btn primary" style={{ width: "100%", marginTop: 8 }}
              onClick={() => { if (pinInput === meta.adminPin) { setAdmin(true); setPinInput(""); } else flash("비밀번호가 일치하지 않아요"); }}>입장</button>
          </div>
        </div>
      );
    }
    const rows = buildRows();
    const finalRows = [...rows].sort((a, b) => (b.fin ?? -1e9) - (a.fin ?? -1e9));
    const g1Rows = [...rows].sort((a, b) => (b.g1 ?? -1e9) - (a.g1 ?? -1e9));
    const g2Rows = [...rows].sort((a, b) => (b.g2 ?? -1e9) - (a.g2 ?? -1e9));
    const g3Rows = [...rows].sort((a, b) => (b.g3 ?? -1e9) - (a.g3 ?? -1e9));
    const teamRows = teams.map((t, ti) => {
      const mine = rows.filter((r) => r.ti === ti);
      const anyV = mine.some((r) => r.fin != null);
      return { name: t.name, fin: anyV ? mine.reduce((s, r) => s + (r.fin || 0), 0) : null };
    }).sort((a, b) => (b.fin ?? -1e9) - (a.fin ?? -1e9));

    return (
      <>
        <div className="rank-head">
          <h2>⚙ 관리자 페이지 <span className="dim">({session.name})</span></h2>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn primary slim" onClick={downloadCSV}>원본 데이터 CSV 다운로드</button>
            <button className="btn ghost slim" onClick={() => setAdmin(false)}>잠금</button>
          </div>
        </div>

        <h2 className="sec">차수 셋팅 <span className="dim">(차수 선택·신설, 조/회사 수 조정 — 학습자 화면에 즉시 반영)</span></h2>
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="form-head" style={{ marginBottom: 8 }}>
            <select value={sid} onChange={(e) => { setSid(e.target.value); setConfirmDel(false); }} style={{ flex: 1, padding: 10, borderRadius: 10, border: "1px solid var(--line)", fontSize: 14 }}>
              {meta.sessions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <button className="btn ghost slim" onClick={addSession}>＋ 새 차수 신설</button>
            <button className="btn danger slim" onClick={() => setConfirmDel(true)}>🗑 이 차수 삭제</button>
          </div>
          {confirmDel && (
            <div className="del-confirm">
              <span>⚠️ <b>'{session.name}'</b>를 삭제하면 이 차수의 모든 조·회사·회기 기록이 <b>영구 삭제</b>되며 되돌릴 수 없어요.{meta.sessions.length <= 1 && " 마지막 차수이므로 삭제 후 빈 새 1차수가 자동으로 만들어집니다."} 정말 삭제할까요?</span>
              <div className="form-head" style={{ marginTop: 8, marginBottom: 0 }}>
                <button className="btn danger slim" onClick={deleteSession}>네, 삭제합니다</button>
                <button className="btn ghost slim" onClick={() => setConfirmDel(false)}>취소</button>
              </div>
            </div>
          )}
          <table className="check-tbl">
            <thead><tr><th>조</th><th>회사 수 (3~4)</th><th>회사 명단</th></tr></thead>
            <tbody>
              {teams.map((t, ti) => (
                <tr key={ti}>
                  <td>{t.name}</td>
                  <td>
                    <span className="mini-stp">
                      <button onClick={() => setCompanyCount(ti, t.companies.length - 1)}>−</button>
                      <b>{t.companies.length}</b>
                      <button onClick={() => setCompanyCount(ti, t.companies.length + 1)}>＋</button>
                    </span>
                  </td>
                  <td className="dim" style={{ fontSize: 12 }}>{t.companies.join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="form-head" style={{ marginTop: 8 }}>
            <button className="btn ghost slim" onClick={addTeam}>＋ 조 추가 (최대 5)</button>
            <button className="btn ghost slim" onClick={removeTeam}>− 마지막 조 삭제</button>
          </div>
        </div>

        <div className="rank-head"><h2>🏆 최종 우승 순위 <span className="dim">(Game 2+3 누적이익 · 11~28회기 · HB)</span></h2></div>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th className="stick">순위</th><th>조</th><th>회사</th><th>11~13</th><th>14~16</th><th>17~19</th><th>G2 합계</th><th>20~22</th><th>23~25</th><th>26~28</th><th>G3 합계</th><th>최종 누적</th></tr></thead>
            <tbody>
              {finalRows.map((r, i) => (
                <tr key={r.key} className={i === 0 && r.fin != null ? "row-total" : ""}>
                  <td className="stick">{r.fin == null ? "–" : i + 1 + "위"}{i === 0 && r.fin != null && " 👑"}</td>
                  <td>{r.team}</td><td>{r.name}</td>
                  <td><HB v={r.b1} /></td><td><HB v={r.b2} /></td><td><HB v={r.b3} /></td><td><b><HB v={r.g2} /></b></td>
                  <td><HB v={r.b4} /></td><td><HB v={r.b5} /></td><td><HB v={r.b6} /></td><td><b><HB v={r.g3} /></b></td>
                  <td><b><HB v={r.fin} /></b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h2 className="sec">Game별 점수·이익 순위</h2>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th className="stick">순위</th><th>Game 1 (10회기 공정 점수)</th><th>점수</th><th>Game 2 (11~19 누적)</th><th>이익</th><th>Game 3 (20~28 누적)</th><th>이익</th></tr></thead>
            <tbody>
              {finalRows.map((_, i) => (
                <tr key={i}>
                  <td className="stick">{i + 1}위</td>
                  <td>{g1Rows[i] && g1Rows[i].g1 != null ? g1Rows[i].team + " " + g1Rows[i].name : <span className="dim">–</span>}</td>
                  <td><HB v={g1Rows[i]?.g1} /></td>
                  <td>{g2Rows[i] && g2Rows[i].g2 != null ? g2Rows[i].team + " " + g2Rows[i].name : <span className="dim">–</span>}</td>
                  <td><HB v={g2Rows[i]?.g2} /></td>
                  <td>{g3Rows[i] && g3Rows[i].g3 != null ? g3Rows[i].team + " " + g3Rows[i].name : <span className="dim">–</span>}</td>
                  <td><HB v={g3Rows[i]?.g3} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h2 className="sec">조별 순위 <span className="dim">(조 내 회사 누적이익 합)</span></h2>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th className="stick">순위</th><th>조</th><th>누적이익 합계</th></tr></thead>
            <tbody>{teamRows.map((r, i) => <tr key={r.name}><td className="stick">{r.fin == null ? "–" : i + 1 + "위"}</td><td>{r.name}</td><td><b><HB v={r.fin} /></b></td></tr>)}</tbody>
          </table>
        </div>

        <h2 className="sec">관리자 비밀번호 변경</h2>
        <div className="card" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input className="pin-input" type="password" inputMode="numeric" placeholder="새 비밀번호" value={pinInput} onChange={(e) => setPinInput(e.target.value)} style={{ flex: 1 }} />
          <button className="btn ghost slim" onClick={() => {
            if (pinInput.trim().length < 4) { flash("4자리 이상으로 정해 주세요"); return; }
            saveMeta({ ...meta, adminPin: pinInput.trim() }); setPinInput(""); flash("비밀번호를 변경했어요");
          }}>변경</button>
        </div>
        <p className="hint">모든 차수의 데이터는 자동 저장되며, 차수를 바꿔도 이전 기록이 유지됩니다.</p>
      </>
    );
  };

  /* ---------- Game 1 입력 폼 ---------- */
  const g1c = calcG1(rec.g1);
  const g1Form = (
    <>
      <div className="form-head">
        <button className="btn primary" onClick={commitTurn}>10회기 공정 입력 완료 · 저장</button>
      </div>
      <div className="banner">🏗 Game 1 점수는 <b>10회기의 공정 현황</b>(건설/가동/포트폴리오)을 기준으로 산정됩니다.</div>
      <div className="two-col">
        {[
          ["전기로", G1_EAF, "eafB", "eafO", g1c.eafPf],
          ["고로", G1_BF, "bfB", "bfO", g1c.bfPf],
        ].map(([title, steps, bK, oK, pf]) => (
          <section key={title} className={"card" + (pf ? " card-done" : "")}>
            <h3>{title} 공정 {pf && <span className="badge">포트폴리오 구성 +4</span>}</h3>
            <table className="check-tbl">
              <thead><tr><th>공정</th><th>건설 (＋1점)</th><th>가동 (＋1점)</th></tr></thead>
              <tbody>
                {steps.map((s, i) => (
                  <tr key={s}>
                    <td>{s}</td>
                    <td><Mini value={rec.g1[bK][i]} onChange={(v) => updateG1(bK, i, v)} /></td>
                    <td><Mini value={rec.g1[oK][i]} max={rec.g1[bK][i]} onChange={(v) => updateG1(oK, i, v)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
      <p className="dim small">포트폴리오: 한 설비의 모든 공정이 <b>건설</b>되어 있으면 자동으로 +4점 (가동 여부와 무관)</p>
      <div className="total-bar">
        <span>건설 {g1c.built} ＋ 가동 {g1c.oper} ＋ 가점 {g1c.bonus}</span>
        <strong className="molten">{g1c.total}점</strong>
      </div>
    </>
  );

  /* ---------- 렌더 ---------- */
  return (
    <div className="shell">
      <style>{CSS}</style>
      <header className="top">
        <div className="brand"><span className="brand-mark">◢</span> STEEL ODYSSEY <span className="brand-sub">단위: HB</span></div>
        <div className="top-ctrl">
          <select value={sid} onChange={(e) => setSid(e.target.value)}>
            {meta.sessions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select value={team} onChange={(e) => { setTeam(+e.target.value); setComp(0); setRenaming(false); }}>
            {teams.map((t, i) => <option key={i} value={i}>{t.name}</option>)}
          </select>
          <select value={comp} onChange={(e) => { setComp(+e.target.value); setRenaming(false); }}>
            {companies.map((c, i) => <option key={i} value={i}>{c}</option>)}
          </select>
          <button className="minib" onClick={() => { setNameDraft(companies[comp] || ""); setRenaming(!renaming); }}>✏️ 사명 변경</button>
        </div>
      </header>
      {renaming && (
        <div className="rename-bar">
          <span>{teams[team].name} · 우리 회사 이름:</span>
          <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} maxLength={12} placeholder="예: 한빛제철"
            onKeyDown={(e) => { if (e.key === "Enter") renameCompany(); }} />
          <button className="btn primary slim" onClick={renameCompany}>저장</button>
          <button className="btn ghost slim" onClick={() => setRenaming(false)}>취소</button>
        </div>
      )}

      <nav className="tabs">
        {[["g1", "Game 1", "1~10회기"], ["g2", "Game 2", "11~19회기"], ["g3", "Game 3", "20~28회기"], ["rank", "순위", "회기별"], ["adm", "관리자", "🔒"]].map(([k, n, s]) => (
          <button key={k} className={"tab" + (tab === k ? " tab-on" : "")} onClick={() => setTabGo(k)}><span>{n}</span>{s && <small>{s}</small>}</button>
        ))}
      </nav>

      <main className="body">
        {tab === "g1" && <>
          <div className="seg">
            <button className={"seg-btn" + (view === "input" ? " on" : "")} onClick={() => { setView("input"); setTurn(10); }}>공정 점수 산정</button>
            <button className={"seg-btn" + (view === "table" ? " on" : "")} onClick={() => { setView("table"); setTurn(10); }}>이익 합산 연습</button>
          </div>
          {view === "input" ? g1Form : profitForm(false)}
        </>}
        {tab === "g2" && <>{turnChips(11, 19)}{segBar("이익 정산표")}{view === "input" ? profitForm(false) : settleG2()}</>}
        {tab === "g3" && <>{turnChips(20, 28)}{segBar("이익 정산표")}{view === "input" ? profitForm(true) : settleG3()}</>}
        {tab === "rank" && rankTab()}
        {tab === "adm" && adminTab()}
      </main>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

/* ================= 스타일 ================= */
const CSS = `
:root{
  --ink:#141b23; --steel:#33475c; --steel-2:#54708c; --line:#d5dce3;
  --bg:#eef1f4; --panel:#ffffff; --molten:#e8590c; --molten-soft:#fff0e6;
  --pos:#1f7a3d; --neg:#c22f2f;
}
*{box-sizing:border-box;margin:0;padding:0}
.shell{min-height:100vh;background:var(--bg);color:var(--ink);
  font-family:-apple-system,'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif;font-size:14px}
.num{font-variant-numeric:tabular-nums}
.pos{color:var(--pos)} .neg{color:var(--neg)} .dim{color:#98a4b0} .small{font-size:12px;margin-top:6px}
.loading{padding:60px;text-align:center;color:var(--steel-2)}

.top{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;
  background:linear-gradient(90deg,#141b23,#243447);color:#fff;padding:10px 14px}
.brand{font-weight:800;letter-spacing:.08em;font-size:15px}
.brand-mark{color:var(--molten)} .brand-sub{font-weight:400;opacity:.6;letter-spacing:0;font-size:12px}
.top-ctrl{display:flex;gap:6px;flex-wrap:wrap}
.top-ctrl select{background:#1d2a38;color:#fff;border:1px solid #3a4a5c;border-radius:8px;padding:7px 10px;font-size:13px}
.minib{background:transparent;color:#cfd8e0;border:1px solid #3a4a5c;border-radius:8px;padding:7px 10px;font-size:13px;cursor:pointer}
.minib:active{background:#3a4a5c}

.tabs{display:flex;background:var(--panel);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:20}
.tab{flex:1;padding:10px 4px;border:none;background:none;cursor:pointer;color:var(--steel-2);
  display:flex;flex-direction:column;align-items:center;gap:2px;font-weight:700;font-size:13px;border-bottom:3px solid transparent}
.tab small{font-weight:400;font-size:10px}
.tab-on{color:var(--ink);border-bottom-color:var(--molten)}

.body{padding:12px;max-width:1200px;margin:0 auto}
.chips{display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;-webkit-overflow-scrolling:touch}
.chip{position:relative;min-width:44px;padding:8px 2px;border-radius:10px;border:1px solid var(--line);
  background:var(--panel);color:var(--steel);font-weight:700;cursor:pointer;flex-shrink:0;
  display:flex;flex-direction:column;align-items:center}
.chip small{font-size:9px;font-weight:400}
.chip-on{background:var(--steel);color:#fff;border-color:var(--steel)}
.chip-prac{border-style:dashed}
.chip-dot{position:absolute;top:4px;right:5px;width:6px;height:6px;border-radius:50%;background:var(--molten)}

.seg{display:flex;background:#dde3e9;border-radius:10px;padding:3px;margin-bottom:10px}
.seg-btn{flex:1;padding:8px;border:none;border-radius:8px;background:none;font-weight:700;color:var(--steel-2);cursor:pointer}
.seg-btn.on{background:var(--panel);color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.12)}

.form-head{display:flex;gap:8px;margin-bottom:10px}
.btn{flex:1;padding:12px;border-radius:10px;font-weight:800;font-size:14px;cursor:pointer;border:1px solid var(--line)}
.btn.slim{flex:none;padding:9px 14px;font-size:13px}
.btn.ghost{background:var(--panel);color:var(--steel)}
.btn.ghost:disabled{opacity:.4}
.btn.primary{background:var(--molten);color:#fff;border-color:var(--molten)}
.btn.primary:active{filter:brightness(.9)}
.btn.danger{background:#fff;color:var(--neg);border-color:#f0c4c4}
.btn.danger:active{background:#fdefef}
.btn.danger:disabled{opacity:.4}
.del-confirm{background:#fdefef;border:1px solid #f0c4c4;border-radius:10px;padding:10px 12px;margin-bottom:10px;font-size:13px;color:#7a1f1f}

.banner{background:#eef4ff;border:1px solid #b9cdf0;color:#2c4a80;border-radius:10px;padding:10px 12px;margin-bottom:10px;font-size:13px}

.pricebox{background:var(--panel);border:1px solid var(--line);border-radius:12px;margin-bottom:10px;overflow:hidden}
.pricebox-head{width:100%;display:flex;justify-content:space-between;align-items:center;padding:10px 12px;
  border:none;background:#f4f6f8;font-weight:700;font-size:13px;cursor:pointer;color:var(--steel)}
.pricebox-body{padding:10px 12px}
.pricebox-body .btn{margin-bottom:8px}
.price-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px}
.price-grid label{font-size:12px;display:flex;flex-direction:column;gap:4px;color:var(--steel-2);font-weight:700}
.price-grid input{border:1px solid var(--line);border-radius:8px;padding:8px;font-size:15px;font-variant-numeric:tabular-nums}

.two-col{display:grid;grid-template-columns:1fr;gap:10px}
@media(min-width:640px){.two-col{grid-template-columns:1fr 1fr}}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px}
.card-done{border-color:var(--molten);box-shadow:0 0 0 2px var(--molten-soft)}
.card h3{font-size:14px;margin-bottom:8px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.badge{background:var(--molten);color:#fff;font-size:11px;padding:2px 8px;border-radius:20px;font-weight:700}
.check-tbl{width:100%;border-collapse:collapse}
.check-tbl th,.check-tbl td{padding:8px 4px;border-top:1px solid var(--line);text-align:center;font-size:13px}
.check-tbl th:first-child,.check-tbl td:first-child{text-align:left}
.check-tbl thead th{border-top:none;color:var(--steel-2);font-size:12px}

.mini-stp{display:inline-flex;align-items:center;gap:8px}
.mini-stp button{width:34px;height:34px;border-radius:8px;border:1px solid var(--line);background:#f4f6f8;
  font-size:17px;font-weight:800;color:var(--steel);cursor:pointer}
.mini-stp b{min-width:20px;text-align:center;font-size:16px;font-variant-numeric:tabular-nums}

.stp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px}
.stp{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:8px 10px}
.stp-label{font-size:12px;color:var(--steel-2);font-weight:700;margin-bottom:6px}
.stp-label em{font-style:normal;font-weight:400}
.stp-row{display:flex;gap:8px;align-items:center}
.stp-btn{width:42px;height:42px;border-radius:10px;border:1px solid var(--line);background:#f4f6f8;
  font-size:20px;font-weight:800;color:var(--steel);cursor:pointer;flex-shrink:0}
.stp-plus{background:var(--steel);color:#fff;border-color:var(--steel)}
.stp-btn:active{filter:brightness(.9)}
.stp-val{flex:1;text-align:center;font-size:18px;font-weight:800;border:none;background:none;
  font-variant-numeric:tabular-nums;min-width:0}
.stp-val:focus{outline:2px solid var(--molten);border-radius:6px}
.stp-fq{font-size:11px;color:var(--steel-2);text-align:center;margin-top:2px;font-variant-numeric:tabular-nums}

.warn{background:#fff7e0;border:1px solid #e8c95c;color:#7a5c00;border-radius:8px;padding:8px 10px;margin-top:8px;font-size:13px}

.total-bar{display:flex;justify-content:space-between;align-items:center;gap:10px;background:var(--ink);color:#cfd8e0;
  border-radius:12px;padding:12px 16px;margin-top:12px;font-size:13px;flex-wrap:wrap}
.total-bar em{font-style:normal;opacity:.6;font-size:12px}
.total-bar .molten{color:var(--molten);font-size:22px;text-shadow:0 0 14px rgba(232,89,12,.5)}

.carbon{border-radius:12px;padding:12px 14px;margin-top:12px;border:1px solid}
.carbon-pos{background:#eef8f0;border-color:#bfe3c8}
.carbon-neg{background:#fdefef;border-color:#f0c4c4}
.carbon-title{font-weight:800;font-size:13px}
.carbon-amount{font-size:22px;font-weight:800;margin:2px 0}
.carbon-formula{font-size:12px;color:var(--steel-2)}

.etcbox{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-top:10px}
.check-line{display:flex;align-items:center;gap:10px;padding:6px 0;font-size:13px;justify-content:space-between}
.check-line input[type=checkbox]{width:22px;height:22px;accent-color:var(--molten)}

.tbl-wrap{overflow-x:auto;background:var(--panel);border:1px solid var(--line);border-radius:12px;
  -webkit-overflow-scrolling:touch;margin-bottom:12px}
.tbl-title{padding:10px 12px;font-weight:800;font-size:13px;border-bottom:1px solid var(--line)}
.tbl{border-collapse:collapse;width:100%;font-size:12px}
.tbl th,.tbl td{padding:8px 9px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap;
  font-variant-numeric:tabular-nums}
.tbl thead th{position:sticky;top:0;background:#f4f6f8;color:var(--steel-2);font-size:11px;z-index:2}
.tbl .stick{position:sticky;left:0;background:var(--panel);text-align:left;font-weight:700;z-index:3;
  border-right:1px solid var(--line);cursor:pointer}
.tbl thead .stick{background:#f4f6f8;z-index:4}
.row-prac td{opacity:.65}
.row-block td{background:#f4f6f8;font-weight:600}
.row-block .stick{background:#f4f6f8}
.row-total td{font-weight:800;background:#f8f4ef}
.row-total .stick{background:#f8f4ef}

.notes{background:var(--panel);border:1px dashed var(--line);border-radius:12px;padding:10px 14px;font-size:12px}
.notes-title{font-weight:800;margin-bottom:4px}
.notes ul{margin:6px 0 0 16px;display:flex;flex-direction:column;gap:3px}

.rank-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:10px;flex-wrap:wrap}

.lock{color:#c22f2f;font-size:12px;font-weight:700}
.rename-bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:#fff7e8;border-bottom:1px solid #eadfc8;
  padding:8px 14px;font-size:13px}
.rename-bar input{flex:1;min-width:120px;padding:9px;border:1px solid var(--line);border-radius:8px;font-size:14px}
.pin-wrap{display:flex;justify-content:center;padding:30px 10px}
.pin-card{max-width:320px;width:100%}
.pin-input{padding:10px;border:1px solid var(--line);border-radius:10px;font-size:16px;width:100%;
  font-variant-numeric:tabular-nums;letter-spacing:.2em}
.rank-head h2,.sec{font-size:15px}
.sec{margin:16px 0 8px}
.hint{margin-top:10px;font-size:12px;color:var(--steel-2)}

.toast{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:var(--ink);color:#fff;
  padding:10px 18px;border-radius:24px;font-size:13px;box-shadow:0 4px 16px rgba(0,0,0,.3);z-index:99;white-space:nowrap}
@media(prefers-reduced-motion:no-preference){.toast{animation:pop .2s ease}}
@keyframes pop{from{opacity:0;transform:translateX(-50%) translateY(8px)}to{opacity:1;transform:translateX(-50%)}}
`;
