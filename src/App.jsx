import React, { useState, useMemo, useCallback } from "react";
import './App.css'

// ---- helpers ----------------------------------------------------------

function normStr(v) {
  return (v ?? "").toString().trim();
}

// Words that add noise when comparing a brewery's legal/brand name against
// a venue's check-in name (e.g. "Sierra Nevada Brewing Co." vs
// "Sierra Nevada Brewing Company - Mills River").
const NOISE_WORDS = new Set([
  "brewing",
  "brewery",
  "breweries",
  "brewpub",
  "brewers",
  "brewer",
  "brew",
  "brauerei",
  "brasserie",
  "cervexeria",
  "cerveceria",
  "company",
  "co",
  "inc",
  "llc",
  "ltd",
  "the",
  "craft",
  "beer",
  "beers",
  "ale",
  "works",
  "taproom",
  "tap",
]);

function normalizeForMatch(s) {
  return (s ?? "")
    .toString()
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !NOISE_WORDS.has(w))
    .join(" ")
    .trim();
}

// True if the venue check-in appears to be at the brewery's own location
// (exact or partial name match after stripping generic brewery-industry
// words), as opposed to a bar/bottle shop/restaurant serving that beer.
function isSelfVenue(row) {
  const nv = normalizeForMatch(row.venue_name);
  const nb = normalizeForMatch(row.brewery_name);
  if (!nv || !nb) return false;
  return nv.includes(nb) || nb.includes(nv);
}

function locationKey(row) {
  // Prefer brewery_id when present (most reliable), fall back to a
  // composite of name + city + state + country for records missing it.
  const id = row.brewery_id;
  if (id !== undefined && id !== null && id !== "") return `id:${id}`;
  return `c:${normStr(row.brewery_name).toLowerCase()}|${normStr(
    row.brewery_city
  ).toLowerCase()}|${normStr(row.brewery_state).toLowerCase()}|${normStr(
    row.brewery_country
  ).toLowerCase()}`;
}

function parseDate(s) {
  if (!s) return null;
  const d = new Date(s.replace(" ", "T"));
  return isNaN(d.getTime()) ? null : d;
}

function fmtDate(d) {
  if (!d) return "—";
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function buildBreweries(records) {
  const map = new Map();
  for (const row of records) {
    const key = locationKey(row);
    const checkinDate = parseDate(row.created_at);
    if (!map.has(key)) {
      map.set(key, {
        key,
        name: normStr(row.brewery_name) || "Unknown Brewery",
        city: normStr(row.brewery_city) || "—",
        state: normStr(row.brewery_state) || "—",
        country: normStr(row.brewery_country) || "—",
        visits: 0,
        first: checkinDate,
        last: checkinDate,
        beers: new Set(),
      });
    }
    const b = map.get(key);
    b.visits += 1;
    if (row.beer_name) b.beers.add(row.beer_name);
    if (checkinDate) {
      if (!b.first || checkinDate < b.first) b.first = checkinDate;
      if (!b.last || checkinDate > b.last) b.last = checkinDate;
    }
  }
  return Array.from(map.values()).map((b) => ({
    ...b,
    uniqueBeers: b.beers.size,
  }));
}

// ---- small presentational bits ----------------------------------------

function StampStat({ label, value, accent }) {
  return (
    <div
      className="relative flex flex-col items-center justify-center shrink-0"
      style={{
        width: 108,
        height: 108,
        borderRadius: "50%",
        border: `3px solid ${accent}`,
        background: "#241F19",
        boxShadow: "0 0 0 4px rgba(217,164,65,0.08)",
        transform: "rotate(-3deg)",
      }}
    >
      <span
        className="font-mono tabular-nums leading-none"
        style={{ color: accent, fontSize: 26, fontWeight: 700 }}
      >
        {value}
      </span>
      <span
        className="mt-1 text-[9px] uppercase tracking-[0.15em] text-center px-2"
        style={{ color: "#B8AD98" }}
      >
        {label}
      </span>
    </div>
  );
}

function SortHeader({ label, colKey, sort, onSort, align = "left" }) {
  const active = sort.key === colKey;
  return (
    <th
      onClick={() => onSort(colKey)}
      className={`select-none cursor-pointer px-3 py-2 whitespace-nowrap text-[11px] uppercase tracking-[0.12em] font-mono
        border-b transition-colors ${
          align === "right" ? "text-right" : "text-left"
        }`}
      style={{
        color: active ? "#D9A441" : "#B8AD98",
        borderColor: "#3A3226",
      }}
    >
      <span className="inline-flex items-center gap-1">
        {label}
        <span style={{ opacity: active ? 1 : 0.25, fontSize: 10 }}>
          {active ? (sort.dir === "asc" ? "▲" : "▼") : "▲"}
        </span>
      </span>
    </th>
  );
}

// ---- main component -----------------------------------------------------

export default function BreweryPassport() {
  const [records, setRecords] = useState(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState({ key: "name", dir: "asc" });
  const [dragOver, setDragOver] = useState(false);
  const [onlySelfVenue, setOnlySelfVenue] = useState(true);

  const handleFile = useCallback((file) => {
    if (!file) return;
    setError("");
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        const list = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.checkins)
          ? parsed.checkins
          : Array.isArray(parsed.data)
          ? parsed.data
          : null;
        if (!list) {
          setError(
            "Couldn't find a check-in list in that file. Expected a JSON array of check-ins."
          );
          setRecords(null);
          return;
        }
        setRecords(list);
      } catch (err) {
        setError("That file isn't valid JSON. Double check the export and try again.");
        setRecords(null);
      }
    };
    reader.onerror = () => setError("Couldn't read that file.");
    reader.readAsText(file);
  }, []);

  const scopedRecords = useMemo(() => {
    if (!records) return [];
    return onlySelfVenue ? records.filter(isSelfVenue) : records;
  }, [records, onlySelfVenue]);

  const breweries = useMemo(
    () => buildBreweries(scopedRecords),
    [scopedRecords]
  );

  const stats = useMemo(() => {
    const states = new Set(
      breweries.map((b) => `${b.state}|${b.country}`).filter((s) => s !== "—|—")
    );
    const countries = new Set(breweries.map((b) => b.country).filter((c) => c !== "—"));
    return {
      checkins: scopedRecords.length,
      breweries: breweries.length,
      states: states.size,
      countries: countries.size,
    };
  }, [breweries, scopedRecords]);

  const filtered = useMemo(() => {
    if (!query.trim()) return breweries;
    const q = query.toLowerCase();
    return breweries.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.city.toLowerCase().includes(q) ||
        b.state.toLowerCase().includes(q) ||
        b.country.toLowerCase().includes(q)
    );
  }, [breweries, query]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    const { key, dir } = sort;
    arr.sort((a, b) => {
      let av = a[key];
      let bv = b[key];
      if (av instanceof Date || bv instanceof Date) {
        av = av ? av.getTime() : -Infinity;
        bv = bv ? bv.getTime() : -Infinity;
      } else if (typeof av === "number" || typeof bv === "number") {
        av = av ?? -Infinity;
        bv = bv ?? -Infinity;
      } else {
        av = (av ?? "").toString().toLowerCase();
        bv = (bv ?? "").toString().toLowerCase();
      }
      if (av < bv) return dir === "asc" ? -1 : 1;
      if (av > bv) return dir === "asc" ? 1 : -1;
      return 0;
    });
    return arr;
  }, [filtered, sort]);

  const onSort = (key) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "asc" }
    );
  };

  const reset = () => {
    setRecords(null);
    setFileName("");
    setError("");
    setQuery("");
  };

  return (
    <div
      className="min-h-full w-full font-sans"
      style={{
        background:
          "radial-gradient(ellipse at top, #241F19 0%, #1B1712 60%)",
        color: "#EDE6D6",
      }}
    >
      <div className="max-w-5xl mx-auto px-5 py-8">
        {/* Header / signature stamp block */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-6 mb-8">
          <div>
            <div
              className="text-[11px] font-mono uppercase tracking-[0.3em] mb-2"
              style={{ color: "#B5651D" }}
            >
              Field Notes · Check-in Ledger
            </div>
            <h1
              className="uppercase leading-[0.95]"
              style={{
                fontSize: 40,
                fontWeight: 800,
                letterSpacing: "-0.02em",
                color: "#EDE6D6",
              }}
            >
              Brewery
              <br />
              <span style={{ color: "#D9A441" }}>Passport</span>
            </h1>
            <p className="mt-3 text-sm max-w-sm" style={{ color: "#B8AD98" }}>
              Upload an Untappd check-in export. Every brewery you've stepped
              into gets stamped in below.
            </p>
          </div>

          {records && (
            <div className="flex gap-3">
              <StampStat label="Check-ins" value={stats.checkins} accent="#D9A441" />
              <StampStat label="Breweries" value={stats.breweries} accent="#B5651D" />
              <StampStat label="States" value={stats.states} accent="#6B7A5E" />
              <StampStat label="Countries" value={stats.countries} accent="#8C9E7E" />
            </div>
          )}
        </div>

        {/* Upload zone */}
        {!records && (
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              handleFile(e.dataTransfer.files?.[0]);
            }}
            className="block cursor-pointer transition-all"
            style={{
              border: `2px dashed ${dragOver ? "#D9A441" : "#4A4032"}`,
              borderRadius: 18,
              background: dragOver ? "rgba(217,164,65,0.06)" : "#211C16",
              padding: "56px 24px",
              textAlign: "center",
            }}
          >
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <div
              className="mx-auto mb-4 flex items-center justify-center"
              style={{
                width: 56,
                height: 56,
                borderRadius: "50%",
                border: "2px solid #D9A441",
                color: "#D9A441",
              }}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                <path
                  d="M12 16V4M12 4l-4 4M12 4l4 4M5 20h14"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div
              className="font-mono uppercase tracking-[0.12em] text-sm mb-1"
              style={{ color: "#EDE6D6" }}
            >
              Drop your check-in export here
            </div>
            <div className="text-xs" style={{ color: "#7A6F5C" }}>
              or click to browse · .json
            </div>
          </label>
        )}

        {error && (
          <div
            className="mt-4 text-sm font-mono px-4 py-3 rounded-lg"
            style={{
              background: "rgba(180,60,40,0.12)",
              border: "1px solid rgba(180,60,40,0.4)",
              color: "#E39C8C",
            }}
          >
            {error}
          </div>
        )}

        {/* Results */}
        {records && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div className="text-xs font-mono" style={{ color: "#7A6F5C" }}>
                {fileName} · {sorted.length} of {breweries.length} location
                {breweries.length === 1 ? "" : "s"} shown
                {onlySelfVenue && (
                  <span> · {stats.checkins} of {records.length} check-ins matched a taproom visit</span>
                )}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <label
                  className="flex items-center gap-2 text-xs font-mono px-3 py-1.5 rounded-md cursor-pointer select-none"
                  style={{ border: "1px solid #4A4032", color: "#B8AD98" }}
                  title="Only count check-ins where you checked in at the brewery's own venue, not a bar or bottle shop serving their beer"
                >
                  <input
                    type="checkbox"
                    checked={onlySelfVenue}
                    onChange={(e) => setOnlySelfVenue(e.target.checked)}
                    className="accent-[#D9A441]"
                  />
                  Taproom visits only
                </label>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter by name, city, state, country…"
                  className="text-sm px-3 py-1.5 rounded-md outline-none font-mono"
                  style={{
                    background: "#241F19",
                    border: "1px solid #3A3226",
                    color: "#EDE6D6",
                    width: 260,
                  }}
                />
                <button
                  onClick={reset}
                  className="text-xs font-mono uppercase tracking-wide px-3 py-1.5 rounded-md"
                  style={{
                    border: "1px solid #4A4032",
                    color: "#B8AD98",
                  }}
                >
                  New file
                </button>
              </div>
            </div>

            <div
              className="overflow-x-auto rounded-xl"
              style={{ border: "1px solid #3A3226", background: "#1E1912" }}
            >
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <SortHeader label="Brewery" colKey="name" sort={sort} onSort={onSort} />
                    <SortHeader label="City" colKey="city" sort={sort} onSort={onSort} />
                    <SortHeader label="State" colKey="state" sort={sort} onSort={onSort} />
                    <SortHeader label="Country" colKey="country" sort={sort} onSort={onSort} />
                    <SortHeader label="Visits" colKey="visits" sort={sort} onSort={onSort} align="right" />
                    <SortHeader label="Beers Tried" colKey="uniqueBeers" sort={sort} onSort={onSort} align="right" />
                    <SortHeader label="First Visit" colKey="first" sort={sort} onSort={onSort} align="right" />
                  </tr>
                </thead>
                <tbody className="font-mono text-sm">
                  {sorted.map((b, i) => (
                    <tr
                      key={b.key}
                      style={{
                        background: i % 2 === 0 ? "transparent" : "rgba(255,255,255,0.02)",
                      }}
                    >
                      <td className="px-3 py-2 whitespace-nowrap" style={{ color: "#EDE6D6" }}>
                        {b.name}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap" style={{ color: "#B8AD98" }}>
                        {b.city}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap" style={{ color: "#B8AD98" }}>
                        {b.state}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap" style={{ color: "#B8AD98" }}>
                        {b.country}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums" style={{ color: "#D9A441" }}>
                        {b.visits}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums" style={{ color: "#8C9E7E" }}>
                        {b.uniqueBeers}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap" style={{ color: "#7A6F5C" }}>
                        {fmtDate(b.first)}
                      </td>
                    </tr>
                  ))}
                  {sorted.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-3 py-10 text-center" style={{ color: "#7A6F5C" }}>
                        Nothing matches "{query}".
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
